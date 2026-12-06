import { formatAddressLine } from "@/lib/catalog/address-line";
import { HAS_HOLIDAY_EXTRA, POINTED_AT } from "@/lib/deliveries/row-state";
import { appTodayIso } from "@/lib/dates/today";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { ValidationError, cutoffMsFor, parseIsoDateUtc, weekdayKey, zonedDateIso } from "@foundry/commons";
import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type Tx } from "@/db/client";
import { deliveries, deliveryCategorySwaps, deliveryExtraTiffins, deliveryFrequencies, deliveryMoves, deliveryZones, orderActivities, orders, plans, users } from "@/db/schema";
import { mealSizeAllowedDays, mealSizeServesWeekends } from "./weekend-dish";
import { getAppSettings } from "@/lib/settings";
import { allowedDaysError, orderDeliveryDays, planDaysError, planDeliveryDays, planWeek, type DayOfWeek, type TrialDays } from "@/lib/deliveries/schedule/delivery-days";
import { subscriptionDeliveryDates } from "@/lib/deliveries/schedule/delivery-dates";
import { trialDeliveryDates } from "@/lib/trial/schedule";
import { MAX_TIFFINS_PER_TRIP, combinedCapError, countsToCoverage, coveredDates, dateCounts, mergeBlockReason, shiftTiffin, swapAppliesTo, tiffinTotal, tripCoverage } from "@/lib/deliveries/schedule/coverage";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras";
import { carryTripDateIso } from "@/lib/deliveries/schedule/carry-trip";
import { findZone } from "@/lib/catalog/zone-match";
import type { AddressInput, AddressScope } from "@foundry/address";
import { addressService } from "@/lib/services/addresses.service";
import { resolveDropOff, setAddressDropOff } from "./address-drop-off.service";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { refreshStopBestEffort, removeStopsBestEffort, restoreStopsBestEffort, type OptimoSyncedRow } from "@/lib/optimoroute/stops";
import { enqueueNotification } from "@/lib/notifications/enqueue";
import { orderTemplateVars } from "@/lib/notifications/events";
import { enqueueOrderNotice } from "@/lib/notifications/order-notice";
import { LABEL_STATUS } from "@/lib/deliveries/label-status";
import { nextOpenPlanDay } from "@/lib/deliveries/next-open-day";
import { assertDayOutsideOtherPlans, otherPlanDays, planFoodCategory } from "../orders/order-window";
import { isQuantityOrder, plannedMealDeliveries, weeklyUnitsOf } from "@/lib/orders/ordering";
import { applyDraftPicks, carryPicks, retargetPicks } from "@/lib/menu/meal-picks.service";
import { TEMPLATES } from "@/lib/catalog/templates";
import { holidayForOrderDate } from "./holiday-dates";
import { assertPlanEditable } from "./plan-editable";
import { orderPaymentStatuses } from "@/lib/payments/order-payments";
import { complimentaryBlocker } from "@/lib/orders/display-status";
import { clearLookOutOnEnd } from "@/lib/orders/look-out";
import { holdAwaitingReconcile, humanDate } from "@/lib/deliveries/view";
import { isCustomerPaused, isLapsedPause, lapsePausedRows, lapsedPauseDates, releasePausedRows } from "./pause-state";
import { addDaysIso, daysBetween, isWeekendDay, utcIso } from "@foundry/commons/util/dates";
import { PartialWeeklyDropError, isWeeklyOption } from "@/lib/schedule/weekly";
import { lockOrder } from "../orders/order-lock";


async function assertOrderNotTrial(tx: Tx, orderId: bigint): Promise<void> {
  const [row] = await tx.select({ trialLength: orders.trialLength }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (row?.trialLength != null) throw new ValidationError("A trial can only have its dishes edited.");
}

type Order = typeof orders.$inferSelect;
type Delivery = typeof deliveries.$inferSelect;

/**
 * Carries one delivery's applied swaps onto its replacement. Used by reschedule,
 * where the SAME day moves: a per-day override the customer made must survive
 * the move rather than snapping back to the subscription default.
 */
export async function copyDeliverySwaps(
  tx: Tx,
  fromDeliveryId: bigint,
  toDeliveryId: bigint,
  /** Date a NULL for_date resolves to on the copy. Pass the source's own date whenever the copy's
   *  own date differs from it, or the swap would silently move to another eating day. */
  resolveNullTo?: string,
): Promise<void> {
  const rows = await tx.select().from(deliveryCategorySwaps)
    .where(eq(deliveryCategorySwaps.deliveryId, fromDeliveryId)).orderBy(asc(deliveryCategorySwaps.id));
  if (rows.length === 0) return;
  await tx.insert(deliveryCategorySwaps).values(rows.map((r) => ({
    deliveryId: toDeliveryId,
    fromCategory: r.fromCategory,
    toCategory: r.toCategory,
    qtyFrom: r.qtyFrom,
    qtyTo: r.qtyTo,
    fromRow: r.fromRow,
    receiveTu: r.receiveTu,
    forDate: r.forDate ?? resolveNullTo ?? null,
  })));
}

/**
 * Materializes the delivery-drop rows for an order. Tiffin total is unaffected by this
 * function (pricing already fixed order.tiffinCount at checkout using deliveryDays.length,
 * weekend days included) — this only decides how that total is DISTRIBUTED across rows.
 *
 * There is no physical Saturday/Sunday route: a weekend add-on ships with the same week's
 * Friday instead, so a "sat"/"sun" entry never gets its own row — it adds `persons` tiffin
 * units onto that Friday's row (tiffinUnits) instead. Friday is always a base delivery day
 * (both "mwf" and the 5-day pattern include it), so the Friday row it bundles onto is
 * guaranteed to already exist earlier in the same walk — the fallback branch below is a
 * defensive backstop, not the expected path, so a bundle target is never silently dropped.
 *
 * Idempotent: returns 0 and inserts nothing if the order already has deliveries. Caller
 * supplies the transaction; this is a write path only, called from both routes that put an
 * order into "active".
 */
export async function materializeDeliveries(tx: Tx, order: Order): Promise<number> {
  const [existing] = await tx.select({ id: deliveries.id }).from(deliveries)
    .where(eq(deliveries.orderId, order.id)).limit(1);
  if (existing) return 0;

  const [freq] = await tx.select({ key: deliveryFrequencies.key, daysPerWeek: deliveryFrequencies.daysPerWeek, weekdays: deliveryFrequencies.weekdays })
    .from(deliveryFrequencies).where(eq(deliveryFrequencies.id, order.frequencyId)).limit(1);
  if (!freq) throw new ValidationError("Delivery frequency not found");

  type Row = { deliveryDate: string; tiffinUnits: number; coversDates?: string[] };
  const rows: Row[] = [];

  if (isQuantityOrder(order)) {
    // Tested before the three day shapes: a meal order has no eating days and persons is 1.
    const weekdays = orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });
    const split = order.unitsPerDelivery ?? [];
    const trial = order.trialLength != null;
    if (split.length !== (trial ? 1 : weekdays.length)) throw new ValidationError("The meal split doesn't match the delivery days");
    for (const d of plannedMealDeliveries({ startDate: order.startDate, durationWeeks: order.durationWeeks, unitsPerDelivery: split, trial }, weekdays)) rows.push({ deliveryDate: d.date, tiffinUnits: d.units });
    const total = rows.reduce((n, r) => n + r.tiffinUnits, 0);
    if (total !== order.tiffinCount) {
      throw new ValidationError(`Delivery plan carries ${total} meals but the order is priced for ${order.tiffinCount}`);
    }
  } else if (order.trialLength != null) {
    const dates = trialDeliveryDates(order.startDate, order.trialLength, order.trialWeekdays ?? []);
    for (const date of dates) rows.push({ deliveryDate: date, tiffinUnits: order.persons });
    const total = rows.reduce((n, r) => n + r.tiffinUnits, 0);
    if (total !== order.tiffinCount) {
      throw new ValidationError(`Delivery plan carries ${total} tiffins but the order is priced for ${order.tiffinCount}`);
    }
  } else if (order.eatingDays?.length) {
    // Delivery days come from the frequency row alone; eating days (weekends included)
    // ride the nearest earlier delivery, so a trip's tiffinUnits is its carried days.
    const week = planWeek(
      orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }),
      order.eatingDays as DayOfWeek[],
    );
    if (!week) throw new ValidationError("An eating day falls before the first delivery day of this frequency");
    const unitsByDay = new Map(week.map((t) => [t.day, t.units]));
    const dates = subscriptionDeliveryDates({ startDate: order.startDate, durationWeeks: order.durationWeeks, deliveryDays: week.map((t) => t.day) });
    const carriedByDay = new Map(week.map((t) => [t.day, t.days]));
    for (const d of dates) {
      rows.push({
        deliveryDate: d.dateIso,
        tiffinUnits: unitsByDay.get(d.dayOfWeek)! * order.persons,
        coversDates: tripCoverage(d.dateIso, d.dayOfWeek, carriedByDay.get(d.dayOfWeek)!),
      });
    }
    const total = rows.reduce((n, r) => n + r.tiffinUnits, 0);
    if (total !== order.tiffinCount) {
      throw new ValidationError(`Delivery plan carries ${total} tiffins but the order is priced for ${order.tiffinCount}`);
    }
  } else {
    const deliveryDays = planDeliveryDays(order, { key: freq.key, weekdays: freq.weekdays as DayOfWeek[] | null });

    // orderDeliveryDays hardcodes 3 weekdays for "mwf" and 5 otherwise, independent of the
    // frequency row. If an admin edits daysPerWeek, pricing's tiffinCount and the row count
    // silently diverge — refuse to create a subscription whose rows contradict its price.
    const baseDays = deliveryDays.filter((d) => !isWeekendDay(d)).length;
    if (!isWeeklyOption(freq) && baseDays !== freq.daysPerWeek) {
      throw new ValidationError(
        `Frequency "${freq.key}" declares ${freq.daysPerWeek} days/week but resolves to ${baseDays}`,
      );
    }

    const dates = subscriptionDeliveryDates({
      startDate: order.startDate,
      durationWeeks: order.durationWeeks,
      deliveryDays,
    });

    const rowByDate = new Map<string, Row>();
    for (const d of dates) {
      if (isWeekendDay(d.dayOfWeek)) {
        const fridayIso = addDaysIso(d.dateIso, d.dayOfWeek === "sat" ? -1 : -2);
        const friday = rowByDate.get(fridayIso);
        if (friday) {
          friday.tiffinUnits += order.persons;
          continue;
        }
        // Shouldn't happen (Friday is always a base day) — don't drop a real customer's
        // tiffin over it, just give the weekend day its own row instead of merging.
      }
      const newRow: Row = { deliveryDate: d.dateIso, tiffinUnits: order.persons };
      rows.push(newRow);
      rowByDate.set(d.dateIso, newRow);
    }
  }

  const { timezone, cutoffHour } = await getAppSettings();
  const created = await tx.insert(deliveries).values(rows.map((r) => ({
    orderId: order.id,
    deliveryDate: r.deliveryDate,
    status: "scheduled" as const,
    cutoffAt: cutoffMsFor(r.deliveryDate, cutoffHour, timezone),
    tiffinUnits: r.tiffinUnits,
    coversDates: r.coversDates ?? null,
  }))).returning({ id: deliveries.id, deliveryDate: deliveries.deliveryDate, tiffinUnits: deliveries.tiffinUnits, organizationId: deliveries.organizationId });
  if (isQuantityOrder(order)) await applyDraftPicks(tx, order, created);
  return rows.length;
}

/** Admin panel view: every row, all statuses, originals and make-ups. Does not hide paused/skipped/cancelled rows. */
export async function listDeliveries(orderId: bigint): Promise<Delivery[]> {
  return db.select().from(deliveries).where(eq(deliveries.orderId, orderId)).orderBy(asc(deliveries.deliveryDate));
}

/** Rows past their snapshotted cutoff are immutable. cutoff_at is never re-derived. */
export function assertMutable(row: Delivery): void {
  if (isCutoffPassed(row.cutoffAt, Date.now())) {
    throw new ValidationError("This delivery is locked — its cutoff has passed");
  }
}

function assertOriginal(row: Delivery): void {
  // A make-up cannot itself be skipped or paused: that would spawn a make-up of a make-up and
  // grow the tail without bound.
  if (row.makeupForDeliveryId !== null) {
    throw new ValidationError("A make-up delivery cannot be skipped or paused");
  }
}

export async function loadByPublicId(tx: Tx, publicId: string): Promise<Delivery> {
  const [row] = await tx.select().from(deliveries).where(eq(deliveries.publicId, publicId)).limit(1);
  if (!row) throw new ValidationError("Delivery not found");
  return row;
}

/** Pre-lock lookup: only orderId, so we know what to lock before trusting any other column. */
export async function loadOrderIdByPublicId(tx: Tx, publicId: string): Promise<bigint> {
  const [row] = await tx.select({ orderId: deliveries.orderId }).from(deliveries)
    .where(eq(deliveries.publicId, publicId)).limit(1);
  if (!row) throw new ValidationError("Delivery not found");
  return row.orderId;
}

/** Marks a scheduled delivery as not delivered (a failed or never-confirmed drop). */
export async function skipDelivery(
  deliveryPublicId: string,
  actorId: bigint | null,
  opts: { bypassCutoffLock?: boolean } = {},
): Promise<{ missedDates: string[] }> {
  let orderId: bigint;
  let syncedRow: OptimoSyncedRow | null = null;
  let missedDates: string[] = [];
  await db.transaction(async (tx) => {
    orderId = await loadOrderIdByPublicId(tx, deliveryPublicId);
    await lockOrder(tx, orderId);
    const row = await loadByPublicId(tx, deliveryPublicId);
    assertOriginal(row);
    // The cutoff lock protects a customer from self-service-cancelling too late. It does
    // not apply when OptimoRoute has reported the stop failed (pullCompletions).
    if (!opts.bypassCutoffLock) assertMutable(row);
    if (row.status !== "scheduled") throw new ValidationError(`Cannot skip a ${row.status} delivery`);
    const updated = await tx.update(deliveries).set({ status: "skipped" })
      .where(and(eq(deliveries.id, row.id), eq(deliveries.status, "scheduled")))
      .returning({ id: deliveries.id });
    if (updated.length === 0) throw new ValidationError(`Cannot skip a ${row.status} delivery`);
    missedDates = coveredDates(row);
    await tx.insert(orderActivities).values({
      orderId, deliveryId: row.id, type: "skipped",
      note: row.coversDates ? `Missed days: ${missedDates.join(", ")}` : null,
      createdBy: actorId,
    });
    syncedRow = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
  });
  await removeStopsBestEffort([syncedRow!]);
  return { missedDates };
}

/** What an admin can set on one delivery. "Delivered" is not a stored status: it is scheduled
 *  plus an OptimoRoute success, which is what the tiffin count and the calendar both read. */
export type AdminDeliveryStatus = "upcoming" | "delivered" | "not_delivered";

const ADMIN_DELIVERY_STATUSES: readonly AdminDeliveryStatus[] = ["upcoming", "delivered", "not_delivered"];

export function isAdminDeliveryStatus(value: string): value is AdminDeliveryStatus {
  return (ADMIN_DELIVERY_STATUSES as readonly string[]).includes(value);
}

/**
 * Admin override for one delivery's delivered / not-delivered outcome. Ignores the cutoff lock:
 * that lock stops a customer changing a day that has already gone out, which is exactly the case
 * an admin is correcting (a completion pull skipped a day that did go out, or the reverse).
 * Does not move tiffins and does not touch the pool. A row whose tiffins already live on another
 * day is refused — editing it would count them twice.
 */
export async function adminSetDeliveryStatus(
  deliveryPublicId: string,
  status: AdminDeliveryStatus,
  actorId: bigint | null,
): Promise<void> {
  let syncedRow: OptimoSyncedRow | null = null;
  let resumed = null as { orderId: bigint; dates: string[] } | null;
  await db.transaction(async (tx) => {
    const orderId = await loadOrderIdByPublicId(tx, deliveryPublicId);
    await lockOrder(tx, orderId);
    let row = await loadByPublicId(tx, deliveryPublicId);
    // A paused day past its cutoff did not go out: it is a hold first, then the rules for a hold apply.
    if (isCustomerPaused(row) && isCutoffPassed(row.cutoffAt, Date.now())) {
      await lapsePausedRows(tx, orderId);
      row = await loadByPublicId(tx, deliveryPublicId);
    }
    if (row.status === "cancelled") throw new ValidationError("A cancelled delivery cannot be changed");
    if (row.status === "paused" && row.holidayId != null) {
      throw new ValidationError("The kitchen is closed that day. Remove the holiday to bring this delivery back.");
    }
    if (row.mergedIntoDeliveryId != null || row.tiffinUnits === 0) {
      throw new ValidationError("This delivery's tiffins were moved. Change the day they moved to.");
    }
    const [moved] = await tx.select({ id: deliveries.id }).from(deliveries)
      .where(or(eq(deliveries.makeupForDeliveryId, row.id), eq(deliveries.holidayExtraForDeliveryId, row.id))).limit(1);
    if (moved) throw new ValidationError("This delivery's tiffins were moved. Change the day they moved to.");

    await assertPlanEditable(tx, orderId, "This subscription can no longer be changed");

    // Nothing goes back onto a day the kitchen is closed.
    if (status === "upcoming" && row.status !== "scheduled") {
      const closed = await holidayForOrderDate(tx, orderId, row.deliveryDate);
      if (closed) throw new ValidationError(`Kitchen is closed on ${humanDate(row.deliveryDate)}: ${closed.name}`);
    }
    // A paused day before cutoff can only be resumed, through the same path as Resume (cutoff, pause-log refund, activity).
    if (row.status === "paused") {
      if (status !== "upcoming") throw new ValidationError("Resume this day first");
      resumed = { orderId, dates: await releasePausedRows(tx, orderId, [row.deliveryDate], actorId) };
      return;
    }

    const now = Date.now();
    // Delivered only once confirmed (OptimoRoute or an admin); the cutoff alone proves nothing.
    // "upcoming" is the unconfirmed state: Upcoming before the cutoff, Awaiting confirmation after.
    const current: AdminDeliveryStatus =
      row.status === "skipped" ? "not_delivered"
      : row.optimoCompletionStatus === "success" ? "delivered"
      : "upcoming";
    if (current === status) return;
    // A delivered stop that went out on the route is OptimoRoute's to call: the next pull would
    // flip a staff change straight back. A driver's mistake is fixed in OptimoRoute, a goodwill
    // meal is a complimentary tiffin.
    if (current === "delivered" && row.routeSyncedAt != null) {
      throw new ValidationError("OptimoRoute confirmed this delivered. Give a complimentary tiffin instead, or fix the stop in OptimoRoute.");
    }
    // A staff hold is final for that day: the stop was pulled and the kitchen planned without it.
    // The tiffin gets a new day via Move. An OptimoRoute failure can still be corrected.
    if (row.status === "skipped" && row.optimoCompletionStatus !== "failed") {
      throw new ValidationError("An on-hold tiffin can't go back to this day. Release it to a new day instead.");
    }

    const dayCame = row.deliveryDate <= zonedDateIso(now, (await getAppSettings()).timezone);
    if (status === "delivered" && !dayCame) {
      throw new ValidationError("This delivery's day hasn't come yet, so it can't be marked Delivered.");
    }

    let patch: Partial<typeof deliveries.$inferInsert>;
    let label: string;
    switch (status) {
      case "upcoming":
        patch = { status: "scheduled", optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null };
        label = isCutoffPassed(row.cutoffAt, now) ? LABEL_STATUS.awaitingConfirmation : "Upcoming";
        break;
      case "delivered":
        patch = { status: "scheduled", optimoCompletionStatus: "success", optimoCompletedAt: row.optimoCompletedAt ?? now, optimoCompletionNote: null };
        label = "Delivered";
        break;
      case "not_delivered":
        // Once the day has come, staff are saying the drop didn't happen: record it the way an
        // OptimoRoute failure is recorded, so it reads Not delivered and can still be corrected.
        // Before the day it is a hold: the tiffin never leaves the kitchen.
        patch = dayCame
          ? { status: "skipped", optimoCompletionStatus: "failed", optimoCompletedAt: now, optimoCompletionNote: "Marked not delivered by staff" }
          : {
            status: "skipped",
            ...(row.optimoCompletionStatus === "success"
              ? { optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null }
              : {}),
          };
        label = dayCame ? LABEL_STATUS.notDelivered : LABEL_STATUS.onHold;
        syncedRow = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
        break;
      default: {
        const unreachable: never = status;
        throw new ValidationError(`Unknown delivery status: ${unreachable}`);
      }
    }
    await tx.update(deliveries).set(patch).where(eq(deliveries.id, row.id));

    const activityType = status === "not_delivered" ? "skipped" : row.status === "scheduled" ? "note" : "unskipped";
    await tx.insert(orderActivities).values({
      orderId, deliveryId: row.id, type: activityType, note: `Admin set delivery status to ${label}`, createdBy: actorId,
    });
  });
  if (syncedRow) await removeStopsBestEffort([syncedRow]);
  if (resumed) await restoreStopsBestEffort(resumed.orderId, resumed.dates, actorId);
}

// Self-join alias used only to test "does a make-up already exist for this row" — a correlated
// NOT EXISTS written via a bare `${deliveries}` interpolation is not guaranteed to alias
// correctly in Drizzle's raw sql tag, so this uses a real join alias instead.
const existingMakeup = alias(deliveries, "existing_makeup");

/** A cancelled/skipped row that had already been synced to OptimoRoute — the caller's cue to
 *  also delete it there. `routeSyncedAt` null means OptimoRoute never had this stop. */

/**
 * Marks every scheduled/paused row (originals and make-ups alike) cancelled. Terminal: cancel()
 * never reactivates, so there is no corresponding "uncancel". Caller owns the transaction/lock —
 * this runs inside orders.service.ts cancel()'s own advisory-locked tx.
 *
 * Returns the cancelled rows' publicId/routeSyncedAt (not just a count) so the caller can clean
 * them up on OptimoRoute after the transaction commits — an external API call has no place
 * inside a DB transaction.
 */
export async function cancelDeliveries(tx: Tx, orderId: bigint): Promise<OptimoSyncedRow[]> {
  return tx.update(deliveries).set({ status: "cancelled" })
    .where(and(eq(deliveries.orderId, orderId), inArray(deliveries.status, ["scheduled", "paused"])))
    .returning({ publicId: deliveries.publicId, routeSyncedAt: deliveries.routeSyncedAt });
}

/**
 * No future non-cancelled rows and no unmaterialized make-up debt -> the subscription is done.
 * A delivered original still reads status='scheduled' (spec 2 has no 'delivered' status), so
 * "no scheduled/paused rows" is the WRONG completion test — it fires the moment every original
 * is skipped/paused (even with future cutoffs, i.e. live debt) and never fires on a happy-path
 * subscription that ran its full course (its past originals stay 'scheduled' forever). The
 * correct test: no row dated today-or-later that isn't cancelled, AND no missed original
 * (paused|skipped, makeup_for_delivery_id IS NULL) still lacking a make-up.
 */
export async function maybeComplete(orderId: bigint): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Lock before any read it guards on: without this, a concurrent reconcileMakeups can insert
    // a fresh make-up (new scheduled debt) between our reads and the update below, and we'd still
    // flip the order to "completed" out from under an outstanding delivery.
    await lockOrder(tx, orderId);

    const { timezone } = await getAppSettings();
    const today = appTodayIso(timezone);

    const [{ n: outstanding }] = await tx.select({ n: sql<number>`count(*)::int` }).from(deliveries).where(and(
      eq(deliveries.orderId, orderId),
      sql`${deliveries.status} != 'cancelled'`,
      gte(deliveries.deliveryDate, today),
    ));
    if (outstanding > 0) return false;

    // Same aliased leftJoin + isNull anti-join formulation as reconcileMakeups — debt counts
    // regardless of cutoff, since a future-cutoff skipped row will still spawn a make-up later.
    const [{ n: debt }] = await tx.select({ n: sql<number>`count(*)::int` })
      .from(deliveries)
      .leftJoin(existingMakeup, eq(existingMakeup.makeupForDeliveryId, deliveries.id))
      .where(and(
        eq(deliveries.orderId, orderId),
        // A missed make-up row is spent, except one a holiday closed: its tiffin is still owed.
        or(isNull(deliveries.makeupForDeliveryId), isNotNull(deliveries.holidayId)),
        inArray(deliveries.status, ["paused", "skipped"]),
        isNull(deliveries.mergedIntoDeliveryId),
        isNull(existingMakeup.id),
        // A day a holiday closed is settled by the days added for it; one still waiting for staff to place stays debt.
        not(HAS_HOLIDAY_EXTRA),
      ));
    if (debt > 0) return false;

    const updated = await tx.update(orders).set({ status: "completed" })
      .where(and(eq(orders.id, orderId), eq(orders.status, "active")))
      .returning({ id: orders.id, organizationId: orders.organizationId });
    if (updated.length === 0) return false;
    await tx.insert(orderActivities).values({
      orderId, type: "status_change", fromStatus: "active", toStatus: "completed",
      note: "Plan over: every delivery is done", organizationId: updated[0]!.organizationId,
    });
    await clearLookOutOnEnd(tx, orderId, "plan over");
    await enqueueOrderNotice(tx, orderId, {
      event: "order_completed",
      title: "Your plan is complete",
      body: "Every tiffin on order {code} has been delivered. Thanks for eating with us.",
      href: "/me/renew",
      dedupeKey: `order_completed:${orderId}`,
    });
    return true;
  });
}

/**
 * Nightly sweep: closes every active order whose plan is over (maybeComplete's rules). Nothing
 * else ever flips an order to completed, so without this a finished plan stays "active" forever.
 */
export async function completeFinishedOrders(): Promise<{ checked: number; completed: number }> {
  const active = await db.select({ id: orders.id }).from(orders).where(eq(orders.status, "active"));
  let completed = 0;
  for (const o of active) if (await maybeComplete(o.id)) completed++;
  return { checked: active.length, completed };
}

/** True when the order's delivery option delivers once a week. */
export async function isWeeklyOrder(tx: Tx | typeof db, frequencyId: bigint): Promise<boolean> {
  const [freq] = await tx.select({ weekdays: deliveryFrequencies.weekdays }).from(deliveryFrequencies).where(eq(deliveryFrequencies.id, frequencyId)).limit(1);
  return isWeeklyOption({ weekdays: freq?.weekdays });
}

/**
 * The days this order can get a delivery on (planDeliveryDays), limited to the meal size's allowed days: a
 * non-veg-only size never gets a make-up, redelivery, holiday extra or complimentary tiffin on a veg-only day,
 * even on an old order whose frequency doesn't fit. If the limit would leave nothing, the frequency's days stand,
 * so a make-up always finds a slot. `trial` picks how a trial's own send days count.
 */
export async function loadPlanDays(tx: Tx | typeof db, order: Order, o: { trial?: TrialDays; weekdaysOnly?: boolean } = {}): Promise<Set<string>> {
  const [freq] = await tx.select({ key: deliveryFrequencies.key, weekdays: deliveryFrequencies.weekdays }).from(deliveryFrequencies)
    .where(eq(deliveryFrequencies.id, order.frequencyId)).limit(1);
  const allowed = await mealSizeAllowedDays(order.mealSizeId, tx);
  return new Set(planDeliveryDays(order, { key: freq!.key, weekdays: freq!.weekdays as DayOfWeek[] | null }, { ...o, allowed }));
}

/** Extras follow the trip; a single-day trip re-dated to the picked eat day carries them there. */
function carriedExtras(extras: string[], eatingDateIso: string | null, own: string[]): string[] {
  return eatingDateIso && own.length === 1 ? extras.map(() => eatingDateIso) : extras;
}

async function replaceExtras(tx: Tx, deliveryId: bigint, eatDates: string[]): Promise<void> {
  await tx.delete(deliveryExtraTiffins).where(eq(deliveryExtraTiffins.deliveryId, deliveryId));
  if (eatDates.length) await tx.insert(deliveryExtraTiffins).values(eatDates.map((eatDate) => ({ deliveryId, eatDate })));
}

async function dropDeliverySwapsForDate(tx: Tx, deliveryId: bigint, tripDate: string, eatDate: string): Promise<void> {
  const rows = await tx.select({ id: deliveryCategorySwaps.id, forDate: deliveryCategorySwaps.forDate }).from(deliveryCategorySwaps).where(eq(deliveryCategorySwaps.deliveryId, deliveryId));
  const gone = rows.filter((r) => swapAppliesTo(r.forDate, tripDate, eatDate)).map((r) => r.id);
  if (gone.length) await tx.delete(deliveryCategorySwaps).where(inArray(deliveryCategorySwaps.id, gone));
}

// A row that lands on a new day starts clean: its stop and completion belonged to the old day.
const ROUTE_RESET = {
  routeDriverSerial: null, routeDriverName: null, routeStopNumber: null, routeSyncedAt: null,
  optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null,
} as const;

/**
 * A row whose tiffins all left (merged into another trip, or replaced by a make-up) still owns
 * its date under deliveries_order_date_unique. A move landing there revives it as a fresh, empty trip.
 */
async function reviveIfEmptied(tx: Tx, row: Delivery, cutoffAt: number, meals = false): Promise<Delivery> {
  if (row.status === "scheduled") return row;
  const [child] = await tx.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.makeupForDeliveryId, row.id)).limit(1);
  if (row.mergedIntoDeliveryId == null && !child) return row;
  // The make-up keeps its tiffin but stops pointing here; delivery_moves still records the move and keeps it locked.
  if (child) await tx.update(deliveries).set({ makeupForDeliveryId: null }).where(eq(deliveries.id, child.id));
  const [revived] = await tx.update(deliveries).set({
    status: "scheduled", cutoffAt, mergedIntoDeliveryId: null, coversDates: meals ? null : [], tiffinUnits: 0, ...ROUTE_RESET,
  }).where(eq(deliveries.id, row.id)).returning();
  await replaceExtras(tx, row.id, []);
  await tx.delete(deliveryCategorySwaps).where(eq(deliveryCategorySwaps.deliveryId, row.id));
  return revived!;
}

/**
 * A cancelled row carries nothing but still owns its date under deliveries_order_date_unique, so
 * a plan trimmed early could never use those days again. Drop it so the day takes a tiffin; one
 * another row or a recorded move still points at stays. Returns the ids dropped.
 */
export async function dropVoidRows(tx: Tx, orderId: bigint, dates: string[]): Promise<Set<bigint>> {
  if (!dates.length) return new Set();
  const gone = await tx.delete(deliveries).where(and(
    eq(deliveries.orderId, orderId),
    eq(deliveries.status, "cancelled"),
    inArray(deliveries.deliveryDate, dates),
    not(POINTED_AT),
    sql`not exists (select 1 from delivery_moves m where m.from_delivery_id = ${deliveries.id} or m.to_delivery_id = ${deliveries.id})`,
  )).returning({ id: deliveries.id });
  return new Set(gone.map((r) => r.id));
}

/** Every move target routes through moveTrip or moveOneTiffin, so one check here closes the day for all of them. */
async function assertNotHoliday(tx: Tx, orderId: bigint, date: string): Promise<void> {
  const holiday = await holidayForOrderDate(tx, orderId, date);
  if (holiday) throw new ValidationError(`Kitchen is closed on ${humanDate(date)}: ${holiday.name}`);
}

/** A meal delivery moves with its stored units and dish choices; combining adds both. No covered dates, no extras. */
async function moveMeals(tx: Tx, order: Order, source: Delivery, targetDate: string, targetCutoff: number, enforceCaps: boolean): Promise<{ id: bigint; merged: boolean; coversDates: string[] }> {
  await dropVoidRows(tx, source.orderId, [targetDate]);
  const [found] = await tx.select().from(deliveries)
    .where(and(eq(deliveries.orderId, source.orderId), eq(deliveries.deliveryDate, targetDate))).limit(1);
  const target = found && (await reviveIfEmptied(tx, found, targetCutoff, true));
  if (!target) {
    const [inserted] = await tx.insert(deliveries).values({
      orderId: source.orderId, deliveryDate: targetDate, status: "scheduled", cutoffAt: targetCutoff,
      makeupForDeliveryId: source.id, tiffinUnits: source.tiffinUnits, coversDates: null,
    }).returning({ id: deliveries.id });
    await carryPicks(tx, source.id, inserted.id, targetDate);
    return { id: inserted.id, merged: false, coversDates: [targetDate] };
  }
  if (target.status !== "scheduled") throw new ValidationError("You already have a delivery on that day");
  const units = target.tiffinUnits + source.tiffinUnits;
  if (enforceCaps) {
    const [plan] = await tx.select({ planType: plans.planType }).from(plans).where(eq(plans.id, order.planId)).limit(1);
    const maxWeeks = TEMPLATES[plan!.planType].maxWeeksPerDelivery;
    const weekly = weeklyUnitsOf(order.unitsPerDelivery);
    const blocked = maxWeeks == null ? null : combinedCapError(units, weekly, maxWeeks);
    if (blocked) throw new ValidationError(blocked);
  }
  await tx.update(deliveries).set({ tiffinUnits: units, coversDates: null }).where(eq(deliveries.id, target.id));
  await carryPicks(tx, source.id, target.id, targetDate);
  await tx.update(deliveries).set({ mergedIntoDeliveryId: target.id }).where(eq(deliveries.id, source.id));
  return { id: target.id, merged: true, coversDates: [targetDate] };
}

/**
 * Moves a WHOLE trip onto `targetDate` (a delivery weekday): payment-shift, re-delivery, a
 * single-tiffin reschedule. If a SCHEDULED trip already sits on targetDate
 * the tiffins merge into it (units add, coverage unions); otherwise a make-up row is inserted.
 * A single-tiffin trip moved to another eat day (`eatingDateIso`) becomes that day's tiffin and
 * takes that day's menu, so its old swaps stay behind. Creates weekend delivery rows only for a weekly option.
 */
async function moveTrip(
  tx: Tx,
  source: Delivery,
  targetDate: string,
  targetCutoff: number,
  eatingDateIso: string | null,
  persons: number,
  enforceCaps = true,
  weekly = false,
): Promise<{ id: bigint; merged: boolean; coversDates: string[] }> {
  await assertNotHoliday(tx, source.orderId, targetDate);
  const [order] = await tx.select().from(orders).where(eq(orders.id, source.orderId)).limit(1);
  if (isQuantityOrder(order!)) return moveMeals(tx, order!, source, targetDate, targetCutoff, enforceCaps);
  const own = coveredDates(source);
  // A weekly drop moves whole: its days keep their offset from the drop, so they follow it to the target.
  const shift = weekly ? daysBetween(source.deliveryDate, targetDate) : 0;
  const carried = weekly ? own.map((d) => addDaysIso(d, shift)) : eatingDateIso && own.length === 1 ? [eatingDateIso] : own;
  const relabel = !weekly && carried.length === 1 && own.length === 1 && carried[0] !== own[0];
  await dropVoidRows(tx, source.orderId, [targetDate]);
  const [found] = await tx.select().from(deliveries)
    .where(and(eq(deliveries.orderId, source.orderId), eq(deliveries.deliveryDate, targetDate))).limit(1);
  const target = found && (await reviveIfEmptied(tx, found, targetCutoff));
  // Legacy rows (no covers_dates) keep their stored units: a bundled Friday must not drop to one day.
  const srcExtraDates = (await loadExtraDates(tx, [source.id])).get(source.id) ?? [];
  const movingExtras = weekly ? srcExtraDates.map((d) => addDaysIso(d, shift)) : carriedExtras(srcExtraDates, eatingDateIso, own);
  const explicit = (d: Delivery, extraCount: number) => (d.coversDates ? (coveredDates(d).length + extraCount) * Math.max(1, persons) : d.tiffinUnits);
  // Swaps written for the trip's own date (NULL for_date) must follow the day they were for.
  const nullFollows = source.coversDates || eatingDateIso == null ? source.deliveryDate : eatingDateIso;

  if (!target) {
    const covers = carried;
    const [inserted] = await tx.insert(deliveries).values({
      orderId: source.orderId,
      deliveryDate: targetDate,
      status: "scheduled",
      cutoffAt: targetCutoff,
      makeupForDeliveryId: source.id,
      tiffinUnits: source.coversDates ? (covers.length + movingExtras.length) * Math.max(1, persons) : source.tiffinUnits,
      coversDates: source.coversDates || eatingDateIso ? covers : null,
    }).returning({ id: deliveries.id });
    await replaceExtras(tx, inserted.id, movingExtras);
    await replaceExtras(tx, source.id, []);
    if (!relabel && !weekly) await copyDeliverySwaps(tx, source.id, inserted.id, source.coversDates ? source.deliveryDate : (eatingDateIso ?? undefined));
    return { id: inserted.id, merged: false, coversDates: covers };
  }

  if (target.status !== "scheduled") throw new ValidationError("You already have a delivery on that day");
  const incoming = new Map<string, number>();
  for (const c of [...carried, ...movingExtras]) incoming.set(c, (incoming.get(c) ?? 0) + 1);
  const targetExtras = (await loadExtraDates(tx, [target.id])).get(target.id) ?? [];
  const blocked = enforceCaps || weekly ? mergeBlockReason(dateCounts(target, targetExtras), incoming) : null;
  if (blocked) throw new ValidationError(blocked);
  const merged = new Map(dateCounts(target, targetExtras));
  for (const [k, v] of incoming) merged.set(k, (merged.get(k) ?? 0) + v);
  const { covers, extras } = countsToCoverage(merged);
  // Units add even when coverage overlaps (moving Wed's tiffin onto a Fri that already eats Fri):
  // the customer paid for both tiffins, the doubled day is recorded in delivery_extra_tiffins.
  await tx.update(deliveries).set({
    tiffinUnits: explicit(source, srcExtraDates.length) + target.tiffinUnits,
    coversDates: covers,
  }).where(eq(deliveries.id, target.id));
  await replaceExtras(tx, target.id, extras);
  await replaceExtras(tx, source.id, []);
  if (!relabel) await copyDeliverySwaps(tx, source.id, target.id, nullFollows);
  await tx.update(deliveries).set({ mergedIntoDeliveryId: target.id }).where(eq(deliveries.id, source.id));
  return { id: target.id, merged: true, coversDates: covers };
}

/**
 * One tiffin leaves a trip that carries several: eaten on `fromEat`, it becomes a tiffin eaten
 * on `toEat`, riding the trip on `targetDate` (possibly the same trip) with that day's menu.
 * The source keeps its status and every other tiffin. A scheduled trip already on targetDate
 * takes it within the 3-tiffin cap; otherwise a new row is inserted (not a make-up: the source
 * is still a live trip).
 *
 * A source carrying only this tiffin (a tiffin that already moved once, moving again) leaves no
 * trail: onto an open day the row itself changes date; onto a scheduled trip it is left empty
 * and the caller drops it.
 */
async function moveOneTiffin(
  tx: Tx,
  source: Delivery,
  fromEat: string,
  toEat: string,
  targetDate: string,
  targetCutoff: number,
  persons: number,
): Promise<{ id: bigint; merged: boolean }> {
  if (targetDate !== source.deliveryDate) await assertNotHoliday(tx, source.orderId, targetDate);
  const per = Math.max(1, persons);
  const srcCounts = dateCounts(source, (await loadExtraDates(tx, [source.id])).get(source.id) ?? []);
  const writeCounts = async (id: bigint, counts: Map<string, number>) => {
    const { covers, extras } = countsToCoverage(counts);
    await tx.update(deliveries).set({ coversDates: covers, tiffinUnits: tiffinTotal(counts) * per }).where(eq(deliveries.id, id));
    await replaceExtras(tx, id, extras);
  };
  const leftSource = shiftTiffin(srcCounts, fromEat, null);
  const dropSwaps = () => (leftSource.has(fromEat) ? Promise.resolve() : dropDeliverySwapsForDate(tx, source.id, source.deliveryDate, fromEat));

  if (targetDate === source.deliveryDate) {
    if (source.status !== "scheduled") throw new ValidationError("This delivery isn't going out. Pick another day.");
    await writeCounts(source.id, shiftTiffin(srcCounts, fromEat, toEat));
    await dropSwaps();
    return { id: source.id, merged: true };
  }

  await dropVoidRows(tx, source.orderId, [targetDate]);
  const [found] = await tx.select().from(deliveries)
    .where(and(eq(deliveries.orderId, source.orderId), eq(deliveries.deliveryDate, targetDate))).limit(1);
  const target = found && (await reviveIfEmptied(tx, found, targetCutoff));
  let targetId: bigint;
  if (target) {
    if (target.status !== "scheduled" || target.mergedIntoDeliveryId) throw new ValidationError("You already have a delivery on that day");
    const targetCounts = dateCounts(target, (await loadExtraDates(tx, [target.id])).get(target.id) ?? []);
    const blocked = mergeBlockReason(targetCounts, new Map([[toEat, 1]]));
    if (blocked) throw new ValidationError(blocked);
    await writeCounts(target.id, shiftTiffin(targetCounts, null, toEat));
    targetId = target.id;
  } else if (leftSource.size === 0) {
    await tx.update(deliveries).set({ deliveryDate: targetDate, cutoffAt: targetCutoff, coversDates: [toEat], tiffinUnits: per, ...ROUTE_RESET })
      .where(eq(deliveries.id, source.id));
    await dropSwaps();
    return { id: source.id, merged: false };
  } else {
    const [inserted] = await tx.insert(deliveries).values({
      orderId: source.orderId,
      deliveryDate: targetDate,
      status: "scheduled",
      cutoffAt: targetCutoff,
      tiffinUnits: per,
      coversDates: [toEat],
    }).returning({ id: deliveries.id });
    targetId = inserted.id;
  }
  await writeCounts(source.id, leftSource);
  await dropSwaps();
  return { id: targetId, merged: !!target };
}

/**
 * A relocated tiffin merged onto another trip and left `row` carrying nothing. A make-up's
 * original stays settled by pointing at the new trip (unsettled, it would earn a second make-up).
 * The row itself goes, unless a move ledger entry or a merged source still hangs off it: then it
 * stays as a settled source showing only the days its own tiffins left from.
 */
async function dropEmptiedCarrier(tx: Tx, row: Delivery, targetId: bigint): Promise<boolean> {
  if (row.makeupForDeliveryId != null) {
    await tx.update(deliveries).set({ makeupForDeliveryId: null }).where(eq(deliveries.id, row.id));
    if (row.makeupForDeliveryId !== targetId) {
      await tx.update(deliveries).set({ mergedIntoDeliveryId: targetId }).where(eq(deliveries.id, row.makeupForDeliveryId));
    }
  }
  const left = await tx.select({ from: deliveryMoves.fromEatDate }).from(deliveryMoves).where(eq(deliveryMoves.fromDeliveryId, row.id));
  const [pointedAt] = await tx.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.mergedIntoDeliveryId, row.id)).limit(1);
  if (left.length === 0 && !pointedAt) {
    await tx.delete(deliveries).where(eq(deliveries.id, row.id));
    return true;
  }
  const ownDays = [...new Set(left.flatMap((m) => (m.from ? [m.from] : [])))].sort();
  await tx.update(deliveries).set({ status: "skipped", mergedIntoDeliveryId: targetId, coversDates: ownDays, tiffinUnits: 0 }).where(eq(deliveries.id, row.id));
  return false;
}

/**
 * Runs when staff approve an e-transfer: trips whose date passed while payment was unconfirmed
 * are moved to the next plan weekdays after the current tail. Those days were never eaten, so a
 * single-day trip becomes the target day's tiffin (that day's menu, old swaps left behind); the
 * kitchen cooks the target day's menu, not the one from weeks ago. Past-dated
 * trips are found by date, so a second run finds nothing. Caller owns the tx and should delete
 * the returned stops from OptimoRoute after commit.
 */
export async function shiftMissedDeliveries(
  tx: Tx,
  orderId: bigint,
  actorId: bigint | null,
): Promise<OptimoSyncedRow[]> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return [];

  const { timezone, cutoffHour } = await getAppSettings();
  const today = appTodayIso(timezone);

  const missed = await tx.select().from(deliveries).where(and(
    eq(deliveries.orderId, orderId),
    eq(deliveries.status, "scheduled"),
    isNull(deliveries.mergedIntoDeliveryId),
    sql`${deliveries.deliveryDate} < ${today}`,
  )).orderBy(asc(deliveries.deliveryDate));
  if (missed.length === 0) return [];

  const weekdays = await loadPlanDays(tx, order, { trial: "sendDays", weekdaysOnly: true });
  const weekly = await isWeeklyOrder(tx, order.frequencyId);
  const yesterday = parseIsoDateUtc(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const floor = utcIso(yesterday);

  const stops: OptimoSyncedRow[] = [];
  for (const row of missed) {
    const [{ max }] = await tx.select({ max: sql<string | null>`max(${deliveries.deliveryDate})` })
      .from(deliveries)
      .where(and(eq(deliveries.orderId, orderId), eq(deliveries.status, "scheduled"), isNull(deliveries.mergedIntoDeliveryId)));
    const tail = max && max > floor ? max : floor;
    const target = await nextOpenPlanDay(tail, {
      days: weekdays,
      skip: async (d) => (await holidayForOrderDate(tx, orderId, d)) != null,
      maxPlanDays: 31,
      exhausted: "last",
    });
    if (!target) throw new ValidationError("Could not find a make-up slot within 30 days");

    await tx.update(deliveries).set({ status: "skipped" }).where(eq(deliveries.id, row.id));
    // ponytail: a multi-day bundle (Mon+Tue, Fri+Sat+Sun) still keeps its old eating days, since
    // moveTrip only relabels single-day trips; spread a bundle over new days if one ever shifts.
    const moved = await moveTrip(tx, row, target, cutoffMsFor(target, cutoffHour, timezone), target, order.persons, true, weekly);
    await tx.insert(orderActivities).values({
      orderId, deliveryId: moved.id, type: "pool_scheduled", createdBy: actorId,
      note: `Missed ${row.deliveryDate} while payment was unconfirmed; moved to ${target}`,
    });
    stops.push({ publicId: row.publicId, routeSyncedAt: row.routeSyncedAt });
  }
  return stops;
}

/**
 * Reschedule moves ONE eating day's tiffin, never a whole bundle. The customer picks the day
 * they want to EAT it (`eatingDateIso`); it snaps to its carrying trip (nearest earlier-or-equal
 * plan weekday — weekends ride Friday) and from then on it IS that day's tiffin: that day's
 * menu, that day's meal picks. All cutoff / past checks use the carrying trip; a trip may carry
 * at most 3 tiffins. Never writes a Saturday/Sunday delivery row.
 *
 * `sourceEatDate` says WHICH eating day's tiffin leaves (required when the trip carries more
 * than one day). The trip keeps delivering (or stays on hold with) everything else.
 *
 * A tiffin can move any number of times while its trip is open. A second move re-targets the
 * first one's delivery_moves row instead of chaining a new one, so the ledger always reads
 * "original day -> where it is eaten now", and moving it back home erases the move.
 *
 * `count` moves that many of `sourceEatDate`'s tiffins (a day can hold several once tiffins have
 * moved onto it), all or nothing.
 */
export async function rescheduleDelivery(
  deliveryPublicId: string,
  eatingDateIso: string,
  actorId: bigint | null,
  sourceEatDate: string | null = null,
  count = 1,
  note?: (carriedOn: string) => string,
): Promise<{ merged: boolean; carriedOn: string }> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_TIFFINS_PER_TRIP) throw new ValidationError("Pick how many tiffins to move.");
  const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoDateRegex.test(eatingDateIso)) throw new ValidationError("Reschedule date must be ISO YYYY-MM-DD");
  if (sourceEatDate != null && !isoDateRegex.test(sourceEatDate)) throw new ValidationError("Source date must be ISO YYYY-MM-DD");

  let oldStop: OptimoSyncedRow | null = null;
  const refreshIds: bigint[] = [];
  const moveOnce = async (tx: Tx) => {
    const orderId = await loadOrderIdByPublicId(tx, deliveryPublicId);
    await lockOrder(tx, orderId);
    await assertOrderNotTrial(tx, orderId);
    // A paused day past its cutoff is a hold by now; convert it before reading the row.
    await lapsePausedRows(tx, orderId);

    const row = await loadByPublicId(tx, deliveryPublicId);
    if (row.status === "paused" && row.holidayId != null) {
      throw new ValidationError("The kitchen is closed that day. This tiffin goes on another day.");
    }
    // A make-up that is still going out can move again. A held or paused one moves ITSELF to the new day
    // (below, `relocate`): it never spawns a make-up of its own, which is what assertOriginal guards against.
    const heldMakeup = (row.status === "skipped" || row.status === "paused") && row.makeupForDeliveryId != null;
    if (row.status !== "scheduled" && !heldMakeup) assertOriginal(row);
    if (heldMakeup && row.pooledAt != null) throw new ValidationError("This tiffin is already back in the plan's pool.");

    const mutableStatuses = ["scheduled", "skipped", "paused"] as const;
    if (!mutableStatuses.includes(row.status as (typeof mutableStatuses)[number])) {
      throw new ValidationError(`Cannot reschedule a ${row.status} delivery`);
    }
    if (row.status === "scheduled") {
      assertMutable(row);
    }
    const { timezone, cutoffHour } = await getAppSettings();
    const lapsed = (await lapsedPauseDates(tx, [orderId])).get(orderId);
    const awaitingReconcile = row.status === "skipped" && holdAwaitingReconcile(
      { cutoffAt: row.cutoffAt, date: row.deliveryDate, optimoCompletionStatus: row.optimoCompletionStatus, lapsedPause: isLapsedPause(row, lapsed) },
      Date.now(),
      timezone,
    );
    if (awaitingReconcile) {
      throw new ValidationError(`This tiffin is on hold. Release it to a new day after midnight, once ${humanDate(row.deliveryDate)}'s deliveries are reconciled.`);
    }

    const order = await assertPlanEditable(tx, orderId, "This subscription can no longer be rescheduled");

    const [freq] = await tx.select({ key: deliveryFrequencies.key, weekdays: deliveryFrequencies.weekdays }).from(deliveryFrequencies)
      .where(eq(deliveryFrequencies.id, order.frequencyId)).limit(1);
    // Trip weekdays never include sat/sun — weekend food rides Friday (one rule for legacy weekend
    // add-ons and eating_days orders) — unless the option's only delivery day is a weekend day.
    const deliveryWeekdays = planDeliveryDays(order, { key: freq!.key, weekdays: freq!.weekdays as DayOfWeek[] | null }, { weekdaysOnly: true });
    const meals = isQuantityOrder(order);
    const carriedOn = carryTripDateIso(eatingDateIso, deliveryWeekdays);
    // Meals have no eating days to ride an earlier truck: the target is a delivery day.
    if (!carriedOn || (meals && carriedOn !== eatingDateIso)) throw new ValidationError("That day isn't on your plan");
    // A size made only on some days: neither the eating day nor the day it rides may fall outside them (the
    // second matters for an old order whose frequency doesn't fit).
    const allowed = await mealSizeAllowedDays(order.mealSizeId, tx);
    const eatErr = meals ? null : planDaysError({
      eatingDays: [weekdayKey(parseIsoDateUtc(eatingDateIso)) as DayOfWeek],
      servesWeekends: await mealSizeServesWeekends(order.mealSizeId, tx),
      allowed,
      trial: false,
    });
    const daysErr = eatErr ?? allowedDaysError([weekdayKey(parseIsoDateUtc(carriedOn)) as DayOfWeek], allowed);
    if (daysErr) throw new ValidationError(daysErr);

    const today = appTodayIso(timezone);
    if (carriedOn < today) throw new ValidationError("Reschedule date cannot be in the past");
    const newCutoff = cutoffMsFor(carriedOn, cutoffHour, timezone);
    if (isCutoffPassed(newCutoff, Date.now())) throw new ValidationError("That day's cutoff has already passed");
    // Plans never overlap: a day another live plan of this customer delivers on is not a move target.
    const other = order.userId == null ? null : (await otherPlanDays(tx, { userId: order.userId, foodCategory: await planFoodCategory(tx, order.planId), excludeOrderId: orderId })).onTrip(carriedOn);
    if (other) {
      const kind = other < order.startDate ? "earlier plan" : "renewal";
      throw new ValidationError(`Your ${kind} already delivers on ${humanDate(carriedOn)}. Pick another day.`);
    }

    const [existingMakeup] = await tx.select({ id: deliveries.id }).from(deliveries)
      .where(or(eq(deliveries.makeupForDeliveryId, row.id), eq(deliveries.holidayExtraForDeliveryId, row.id))).limit(1);
    if (existingMakeup || row.mergedIntoDeliveryId) throw new ValidationError("This delivery has already been rescheduled");

    if (meals || isWeeklyOption(freq!)) {
      if (count !== 1 || (sourceEatDate != null && sourceEatDate !== row.deliveryDate)) throw new PartialWeeklyDropError(meals ? "A meal delivery moves as a whole." : "A weekly drop moves as a whole.");
      if (carriedOn === row.deliveryDate) throw new ValidationError("This delivery isn't going out. Pick another day.");
      const shift = daysBetween(row.deliveryDate, carriedOn);
      if (heldMakeup) {
        // Like a non-weekly held make-up, the row itself moves: no make-up of a make-up.
        await assertNotHoliday(tx, orderId, carriedOn);
        await dropVoidRows(tx, orderId, [carriedOn]);
        const [taken] = await tx.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.orderId, orderId), eq(deliveries.deliveryDate, carriedOn))).limit(1);
        // Meals may combine onto a delivery already going out there; that path is the move below.
        if (taken && !meals) throw new ValidationError("You already have a delivery on that day");
        if (!taken) {
          await tx.update(deliveries).set({ status: "scheduled", deliveryDate: carriedOn, cutoffAt: newCutoff, coversDates: meals ? null : coveredDates(row).map((d) => addDaysIso(d, shift)), ...ROUTE_RESET })
            .where(eq(deliveries.id, row.id));
          const extras = (await loadExtraDates(tx, [row.id])).get(row.id) ?? [];
          if (extras.length) await replaceExtras(tx, row.id, extras.map((d) => addDaysIso(d, shift)));
          if (meals) await retargetPicks(tx, row.id, carriedOn);
          await tx.insert(orderActivities).values({ orderId, deliveryId: row.id, type: "note", note: `Moved the drop to ${carriedOn}`, createdBy: actorId });
          return { merged: false, carriedOn, deliveryId: row.id, orderId };
        }
      }
      if (row.status === "scheduled") {
        const skipped = await tx.update(deliveries).set({ status: "skipped" })
          .where(and(eq(deliveries.id, row.id), eq(deliveries.status, "scheduled")))
          .returning({ id: deliveries.id });
        if (skipped.length === 0) throw new ValidationError(`Cannot reschedule a ${row.status} delivery`);
        oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
      }
      const movedDrop = await moveTrip(tx, row, carriedOn, newCutoff, null, order.persons, true, true);
      await tx.insert(deliveryMoves).values(coveredDates(row).map((d) => ({
        orderId, fromDeliveryId: row.id, toDeliveryId: movedDrop.id, fromEatDate: d, toEatDate: addDaysIso(d, shift), organizationId: row.organizationId,
      })));
      if (movedDrop.merged) refreshIds.push(movedDrop.id);
      await tx.insert(orderActivities).values([
        { orderId, deliveryId: row.id, type: row.status === "scheduled" ? "skipped" : "note", note: `Moved the drop to ${carriedOn}`, createdBy: actorId },
        { orderId, deliveryId: movedDrop.id, type: "pool_scheduled", note: `Drop of ${row.deliveryDate}, now delivered ${carriedOn}`, createdBy: actorId },
      ]);
      return { merged: movedDrop.merged, carriedOn, deliveryId: row.id, orderId };
    }

    const own = coveredDates(row);
    // No source given: the trip's own day, or its only day when it no longer carries its own.
    const fromEat = sourceEatDate ?? (own.includes(row.deliveryDate) ? row.deliveryDate : own.length === 1 ? own[0]! : null);
    if (!fromEat) throw new ValidationError("Pick which day's tiffin to move.");
    const counts = dateCounts(row, (await loadExtraDates(tx, [row.id])).get(row.id) ?? []);
    if (!counts.has(fromEat)) throw new ValidationError("That day isn't part of this trip anymore.");
    if (fromEat === eatingDateIso) throw new ValidationError("Pick a different day");
    const arrivals = await tx.select({ id: deliveryMoves.id, fromDeliveryId: deliveryMoves.fromDeliveryId, fromEatDate: deliveryMoves.fromEatDate })
      .from(deliveryMoves).where(and(eq(deliveryMoves.toDeliveryId, row.id), eq(deliveryMoves.toEatDate, fromEat))).orderBy(asc(deliveryMoves.id));
    // The day's own tiffin leaves first; once only moved-in ones are left, the latest arrival moves on.
    const arrival = counts.get(fromEat)! > arrivals.length ? null : arrivals.at(-1) ?? null;

    const whole = tiffinTotal(counts) === 1;
    const [departed] = await tx.select({ id: deliveryMoves.id }).from(deliveryMoves)
      .where(and(eq(deliveryMoves.fromDeliveryId, row.id), ne(deliveryMoves.toDeliveryId, row.id))).limit(1);
    // A trip that exists only for a moved tiffin relocates: no skipped row, no make-up of a make-up.
    // One whose own tiffin left earlier stays put, so that day keeps reading "Moved to".
    const relocate = whole && carriedOn !== row.deliveryDate && !departed
      && (heldMakeup || (row.status === "scheduled" && (arrival != null || row.makeupForDeliveryId != null)));
    let moved: { id: bigint; merged: boolean };
    if (whole) {
      if (relocate) {
        // Back to scheduled first, so the row relocates exactly like a make-up that is still going out.
        if (heldMakeup) await tx.update(deliveries).set({ status: "scheduled" }).where(eq(deliveries.id, row.id));
        moved = await moveOneTiffin(tx, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons);
        oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
      } else if (carriedOn === row.deliveryDate && row.status === "scheduled") {
        // Same truck, other eat day (Fri's only tiffin eaten Sat instead): relabel in place.
        moved = await moveOneTiffin(tx, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons);
      } else {
        if (carriedOn === row.deliveryDate) throw new ValidationError("This delivery isn't going out. Pick another day.");
        if (row.status === "scheduled") {
          const skipped = await tx.update(deliveries).set({ status: "skipped" })
            .where(and(eq(deliveries.id, row.id), eq(deliveries.status, "scheduled")))
            .returning({ id: deliveries.id });
          if (skipped.length === 0) throw new ValidationError(`Cannot reschedule a ${row.status} delivery`);
          oldStop = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
        }
        moved = await moveTrip(tx, row, carriedOn, newCutoff, eatingDateIso, order.persons);
      }
    } else {
      moved = await moveOneTiffin(tx, row, fromEat, eatingDateIso, carriedOn, newCutoff, order.persons);
    }
    // Re-push every synced stop whose tiffins changed: the source if it keeps delivering, the target on a merge.
    if (row.status === "scheduled" && (!whole || moved.id === row.id)) refreshIds.push(row.id);
    if (moved.merged && moved.id !== row.id) refreshIds.push(moved.id);

    if (!arrival) {
      await tx.insert(deliveryMoves).values({
        orderId, fromDeliveryId: row.id, toDeliveryId: moved.id, fromEatDate: fromEat, toEatDate: eatingDateIso, organizationId: row.organizationId,
      });
    } else if (arrival.fromDeliveryId === moved.id && arrival.fromEatDate === eatingDateIso) {
      await tx.delete(deliveryMoves).where(eq(deliveryMoves.id, arrival.id));
    } else {
      await tx.update(deliveryMoves).set({ toDeliveryId: moved.id, toEatDate: eatingDateIso }).where(eq(deliveryMoves.id, arrival.id));
    }
    let dropped = false;
    if (moved.id !== row.id) {
      // The original whose only tiffin had merged onto this trip follows it to the new one.
      if (arrival?.fromDeliveryId != null && arrival.fromDeliveryId !== moved.id) {
        const [origin] = await tx.select().from(deliveries).where(eq(deliveries.id, arrival.fromDeliveryId)).limit(1);
        const own = origin ? coveredDates(origin) : [];
        if (origin?.mergedIntoDeliveryId === row.id && own.length === 1 && own[0] === arrival.fromEatDate) {
          await tx.update(deliveries).set({ mergedIntoDeliveryId: moved.id }).where(eq(deliveries.id, origin.id));
        }
      }
      if (relocate) dropped = await dropEmptiedCarrier(tx, row, moved.id);
    }
    const where = carriedOn === eatingDateIso ? carriedOn : `${eatingDateIso} (rides ${carriedOn})`;
    await tx.insert(orderActivities).values(
      moved.id === row.id
        ? [{ orderId, deliveryId: row.id, type: "note", note: carriedOn === row.deliveryDate ? `Moved ${fromEat}'s tiffin to ${eatingDateIso} on the same delivery` : `Moved ${fromEat}'s tiffin again, to ${where}`, createdBy: actorId }]
        : [
            { orderId, deliveryId: dropped ? null : row.id, type: whole && row.status === "scheduled" && !relocate ? "skipped" : "note", note: `Moved ${fromEat}'s tiffin to ${where}${moved.merged ? " (merged)" : ""}`, createdBy: actorId },
            { orderId, deliveryId: moved.id, type: "pool_scheduled", note: `${fromEat}'s tiffin from ${row.deliveryDate}, now eaten ${eatingDateIso}`, createdBy: actorId },
          ],
    );
    return { merged: moved.merged, carriedOn, deliveryId: row.id, orderId };
  };
  const result = await db.transaction(async (tx) => {
    let last = await moveOnce(tx);
    for (let i = 1; i < count; i++) last = await moveOnce(tx);
    // In the move's own transaction: a note that fails rolls the move back instead of leaving it half-reported.
    if (note) await tx.insert(orderActivities).values({ orderId: last.orderId, deliveryId: last.deliveryId, type: "note", note: note(last.carriedOn), createdBy: actorId });
    return { merged: last.merged, carriedOn: last.carriedOn };
  });
  if (oldStop) await removeStopsBestEffort([oldStop]);
  for (const id of refreshIds) await refreshStopBestEffort(id);
  return result;
}

/**
 * Staff-only (the caller enforces it): OUR failure — the driver could not deliver — so the whole
 * trip is re-delivered on the order's next delivery day and merged there. Rejects with a
 * ValidationError when no eligible next day exists.
 */
export async function redeliverTrip(
  deliveryPublicId: string,
  actorId: bigint | null,
): Promise<{ targetDate: string; merged: boolean }> {
  let syncedRow: OptimoSyncedRow;
  let targetId: bigint;
  const result = await db.transaction(async (tx) => {
    const orderId = await loadOrderIdByPublicId(tx, deliveryPublicId);
    await lockOrder(tx, orderId);
    await assertOrderNotTrial(tx, orderId);
    const row = await loadByPublicId(tx, deliveryPublicId);
    if (row.status !== "scheduled") throw new ValidationError(`Cannot re-deliver a ${row.status} delivery`);

    const order = await assertPlanEditable(tx, orderId, "This subscription can no longer be re-delivered");
    const { timezone, cutoffHour } = await getAppSettings();
    const today = appTodayIso(timezone);

    // A weekly drop goes after the last drop, as shiftMissedDeliveries does: merged into the next one it would break the 3-tiffin cap.
    const weekly = await isWeeklyOrder(tx, order.frequencyId);
    const [{ max }] = await tx.select({ max: sql<string | null>`max(${deliveries.deliveryDate})` }).from(deliveries)
      .where(and(eq(deliveries.orderId, orderId), eq(deliveries.status, "scheduled"), isNull(deliveries.mergedIntoDeliveryId)));
    const targetDate = await nextOpenPlanDay(weekly && max && max > row.deliveryDate ? max : row.deliveryDate, {
      days: await loadPlanDays(tx, order, { weekdaysOnly: true }),
      maxPlanDays: 30,
      skip: async (cursor) => {
        if (await holidayForOrderDate(tx, orderId, cursor)) return true;
        if (cursor < today || isCutoffPassed(cutoffMsFor(cursor, cutoffHour, timezone), Date.now())) return true;
        const [occupant] = await tx.select().from(deliveries)
          .where(and(eq(deliveries.orderId, orderId), eq(deliveries.deliveryDate, cursor))).limit(1);
        return occupant != null && occupant.status !== "scheduled";
      },
    });
    if (!targetDate) throw new ValidationError("No upcoming delivery day to re-deliver on");

    const skipped = await tx.update(deliveries).set({ status: "skipped" })
      .where(and(eq(deliveries.id, row.id), eq(deliveries.status, "scheduled")))
      .returning({ id: deliveries.id });
    if (skipped.length === 0) throw new ValidationError("Cannot re-deliver a delivery that is no longer scheduled");

    const moved = await moveTrip(tx, row, targetDate, cutoffMsFor(targetDate, cutoffHour, timezone), null, order.persons, false, weekly);
    await tx.insert(orderActivities).values([
      { orderId, deliveryId: row.id, type: "skipped", note: `Re-delivered on ${targetDate} (driver could not deliver)`, createdBy: actorId },
      { orderId, deliveryId: moved.id, type: "pool_scheduled", note: `Re-delivery of ${row.deliveryDate}${moved.merged ? " (merged)" : ""}`, createdBy: actorId },
    ]);
    syncedRow = { publicId: row.publicId, routeSyncedAt: row.routeSyncedAt };
    targetId = moved.id;
    return { targetDate, merged: moved.merged };
  });
  await removeStopsBestEffort([syncedRow!]);
  if (result.merged) await refreshStopBestEffort(targetId!);
  return result;
}

const COMPLIMENTARY_NOTE_MAX = 300;

/**
 * Staff gives one free tiffin on `date` (persons units, like any plan day). Tracked in
 * orders.complimentary_tiffins, never tiffin_count, so pricing and Bills stay untouched. A plan
 * that is over reopens to active; complete-plans closes it again once the day is delivered.
 * One grant per day: the date must be a free delivery weekday of this plan, before its cutoff,
 * and outside any other running plan of the customer. `forDeliveryPublicId` optionally names the
 * past delivery of this plan it makes up for (any status but cancelled: a driver can mark a stop
 * delivered that the customer never got), at most once.
 */
export async function grantComplimentaryTiffin(
  orderPublicId: string,
  input: { date: string; note: string; notify: boolean; forDeliveryPublicId?: string | null },
  actorId: bigint | null,
): Promise<{ deliveryPublicId: string; reopened: boolean }> {
  const note = input.note.trim();
  if (!note) throw new ValidationError("Add a reason for the complimentary tiffin");
  if (note.length > COMPLIMENTARY_NOTE_MAX) throw new ValidationError(`Keep the reason under ${COMPLIMENTARY_NOTE_MAX} characters`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ValidationError("Pick a delivery date");

  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.publicId, orderPublicId)).limit(1);
    if (!found) throw new ValidationError("Order not found");
    await lockOrder(tx, found.id);
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.id)).limit(1);
    if (!order) throw new ValidationError("Order not found");
    if (isQuantityOrder(order)) throw new ValidationError("Free extra tiffins aren't available on meal plans");
    const blocked = complimentaryBlocker(order.status, (await orderPaymentStatuses(tx, [order.id])).get(order.id) ?? []);
    if (blocked) throw new ValidationError(blocked);

    const { timezone, cutoffHour } = await getAppSettings();
    const day = weekdayKey(parseIsoDateUtc(input.date));
    const allowedErr = allowedDaysError([day as DayOfWeek], await mealSizeAllowedDays(order.mealSizeId, tx));
    if (allowedErr) throw new ValidationError(allowedErr);
    if (!(await loadPlanDays(tx, order, { trial: "sendDays", weekdaysOnly: true })).has(day)) {
      throw new ValidationError("Pick one of this plan's delivery days");
    }
    const cutoffAt = cutoffMsFor(input.date, cutoffHour, timezone);
    if (isCutoffPassed(cutoffAt, Date.now())) throw new ValidationError("That day's cutoff has passed. Pick a later day.");
    await assertNotHoliday(tx, order.id, input.date);
    await dropVoidRows(tx, order.id, [input.date]);
    const [taken] = await tx.select({ id: deliveries.id }).from(deliveries)
      .where(and(eq(deliveries.orderId, order.id), eq(deliveries.deliveryDate, input.date))).limit(1);
    if (taken) throw new ValidationError("This plan already has a delivery that day. Pick another day.");
    if (order.userId != null) await assertDayOutsideOtherPlans(tx, { userId: order.userId, foodCategory: await planFoodCategory(tx, order.planId), date: input.date, excludeOrderId: order.id });

    let missed: { id: bigint; deliveryDate: string } | null = null;
    if (input.forDeliveryPublicId) {
      const [m] = await tx.select().from(deliveries)
        .where(and(eq(deliveries.publicId, input.forDeliveryPublicId), eq(deliveries.orderId, order.id))).limit(1);
      if (!m) throw new ValidationError("That missed delivery isn't on this plan");
      if (m.status === "cancelled" || m.mergedIntoDeliveryId != null || m.deliveryDate > appTodayIso(timezone)) {
        throw new ValidationError("Pick a past delivery of this plan");
      }
      const [given] = await tx.select({ id: deliveries.id }).from(deliveries).where(eq(deliveries.complimentaryForDeliveryId, m.id)).limit(1);
      if (given) throw new ValidationError(`${m.deliveryDate} already has a free tiffin for it`);
      missed = { id: m.id, deliveryDate: m.deliveryDate };
    }

    const units = Math.max(1, order.persons);
    const [row] = await tx.insert(deliveries).values({
      orderId: order.id,
      deliveryDate: input.date,
      status: "scheduled",
      cutoffAt,
      tiffinUnits: units,
      coversDates: [input.date],
      complimentaryNote: note,
      complimentaryForDeliveryId: missed?.id ?? null,
      organizationId: order.organizationId,
    }).returning({ id: deliveries.id, publicId: deliveries.publicId });
    await tx.update(orders).set({
      complimentaryTiffins: sql`${orders.complimentaryTiffins} + ${units}`,
      ...(order.status === "completed" ? { status: "active" as const } : {}),
    }).where(eq(orders.id, order.id));

    const reopened = order.status === "completed";
    await tx.insert(orderActivities).values([
      { orderId: order.id, deliveryId: row!.id, type: "complimentary_granted", note: `Complimentary tiffin on ${input.date}${missed ? ` for missed ${missed.deliveryDate}` : ""}: ${note}`, createdBy: actorId, organizationId: order.organizationId },
      ...(reopened
        ? [{ orderId: order.id, type: "status_change" as const, fromStatus: "completed" as const, toStatus: "active" as const, note: "Reopened for a complimentary tiffin", createdBy: actorId, organizationId: order.organizationId }]
        : []),
    ]);

    if (input.notify && order.userId != null) {
      const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, order.userId)).limit(1);
      await enqueueNotification(tx, {
        event: "order_complimentary",
        recipientId: order.userId,
        title: "A free tiffin is on us",
        body: `We added a complimentary tiffin on ${humanDate(input.date)}. ${note}`,
        href: "/me/deliveries",
        data: { order: orderTemplateVars(order.deploymentId, user?.name, { date: humanDate(input.date), reason: note }) },
        dedupeKey: `order_complimentary:${row!.publicId}`,
      });
    }
    return { deliveryPublicId: row!.publicId, reopened };
  });
  return result;
}

/** Postal zone first, then radius circles (active zones only). Rejects an unserviced postal code. */
export async function resolveZoneId(tx: Tx, postalCode: string): Promise<bigint> {
  const rows = await tx.select({
    id: deliveryZones.id,
    name: deliveryZones.name,
    radiusKm: deliveryZones.radiusKm,
    postalPrefixes: deliveryZones.postalPrefixes,
    slotWindow: deliveryZones.slotWindow,
    active: deliveryZones.active,
  }).from(deliveryZones).where(eq(deliveryZones.active, true));
  const zones = rows.map((z) => ({ ...z, radiusKm: z.radiusKm == null ? null : Number(z.radiusKm) }));
  const hit = await findZone(zones, { postalCode });
  // Deliberately asymmetric with createOrder, which WAITLISTS an unmatched postal code: an active subscription may not redirect a drop to an
  // unserviced address, whereas a brand-new order can simply wait for coverage.
  if (!hit) throw new ValidationError("We don't deliver to that postal code");
  return hit.id;
}

export async function setDeliveryAddress(
  deliveryPublicId: string,
  pick: { addressPublicId?: string; newAddress?: AddressInput; dropOff?: DropOffValue },
  scope: AddressScope,
  actorId: bigint | null,
): Promise<void> {
  const deliveryId = await db.transaction(async (tx) => {
    const orderId = await loadOrderIdByPublicId(tx, deliveryPublicId);
    await lockOrder(tx, orderId);
    const row = await loadByPublicId(tx, deliveryPublicId);
    // NOTE: no assertOriginal — re-addressing a make-up is the one mutation make-ups permit.
    assertMutable(row);
    if (row.status !== "scheduled") throw new ValidationError(`Cannot re-address a ${row.status} delivery`);

    let address = null;
    if (pick.addressPublicId) {
      address = await addressService.getRow(scope, pick.addressPublicId, tx);
    } else if (pick.newAddress) {
      address = await addressService.create(scope, pick.newAddress, { tx, ifExists: "reuse" });
    }
    // Drop-off belongs to the address: what was picked under it is saved back, for its next
    // delivery or checkout, whether the address is new or already in the book.
    if (address && pick.dropOff) await setAddressDropOff(scope, { id: address.id }, pick.dropOff, tx);

    let zoneId = null;
    if (address) {
      zoneId = await resolveZoneId(tx, address.postalCode);
    }

    // Omitted = keep this delivery's drop-off; no tag = none at this address.
    const dropOff = pick.dropOff ? await resolveDropOff(pick.dropOff, tx) : undefined;

    // A saved address may carry no recipient name; fall back to the plan's.
    const [plan] = await tx.select({ fullName: orders.fullName }).from(orders).where(eq(orders.id, orderId)).limit(1);
    // Per-delivery changes are never charged: no pricing or ledger writes here.
    const updated = await tx.update(deliveries).set({
      ...(address ? {
        addressId: address.id,
        fullName: address.fullName ?? plan?.fullName ?? null,
        addressLine: address.addressLine,
        addressUnit: address.addressUnit,
        city: address.city,
        postalCode: address.postalCode,
        deliveryInstructions: address.deliveryInstructions,
        zoneId,
      } : {}),
      ...(dropOff ? { deliveryTagId: dropOff.tagId, deliveryStrategyIds: dropOff.strategyIds } : {}),
    })
      .where(and(eq(deliveries.id, row.id), eq(deliveries.status, "scheduled")))
      .returning({ id: deliveries.id });
    if (updated.length === 0) throw new ValidationError(`Cannot re-address a ${row.status} delivery`);
    const to = address
      ? formatAddressLine(address)
      : null;
    await tx.insert(orderActivities).values({
      orderId, deliveryId: row.id, type: "delivery_address_changed", createdBy: actorId,
      note: to ? `${row.deliveryDate} delivery address changed to ${to}` : `${row.deliveryDate} drop-off changed`,
    });
    return row.id;
  });
  await refreshStopBestEffort(deliveryId);
}


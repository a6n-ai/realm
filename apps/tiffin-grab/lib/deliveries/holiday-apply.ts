import { MOVED_AWAY, hasAddressOverride } from "@/lib/deliveries/row-state.d1";
import { appTodayIso } from "@/lib/dates/today";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { RUNNING, inOrderStatuses } from "@/lib/orders/status";
import { isPlanClosed } from "./plan-editable";
import { ValidationError, zonedDateIso } from "@foundry/commons";
import { and, asc, eq, inArray, isNotNull, isNull, ne, not, or, sql } from "drizzle-orm";
import { deliveries, deliveryCategorySwaps, deliveryDishPicks, deliveryExtraTiffins, deliveryMoves, orderActivities, orders } from "@/db/schema";
import { openPlanDays } from "@/lib/deliveries/next-open-day";
import { humanDate } from "@/lib/deliveries/view";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { cutoffAtFor, cutoffSettingsFor, type CutoffSettings } from "@/lib/settings/cutoff-hour";
import type { Tx } from "@/db/client";
import { loadPlanDays, materializeDeliveries } from "./deliveries.service";
import type { OptimoSyncedRow } from "../optimoroute/stops";
import { upcomingHolidays, type HolidayDay } from "./holiday-dates";
import { otherPlanDays, planFoodCategory } from "../orders/order-window";
import { HOLIDAY_DISMISSED, pauseRows } from "./pause-state";
import { addDaysIso, isRealDate } from "@foundry/commons/util/dates";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { carryPicks } from "@/lib/menu/meal-picks.service";

type Order = typeof orders.$inferSelect;
type Q = Parameters<typeof upcomingHolidays>[0];
type Delivery = typeof deliveries.$inferSelect;

export type HolidayApplied = {
  deliveryPublicId: string;
  routeSyncedAt: number | null;
  date: string;
  holidayId: bigint;
  holidayName: string;
  /** Dates of the ordinary deliveries added at plan end; empty when staff must place the day. */
  extraDates: string[];
  /** Why nothing was added (shown to staff); null when the extra days were added. */
  needsPlacing: string | null;
};

/** `owed`: closed days undo could not restore that have no extra day. They stay tagged and in the staff queue. */
export type HolidayUndone = { restored: string[]; left: string[]; owed: string[]; stops: OptimoSyncedRow[] };

/**
 * The next `n` free plan weekdays strictly after `after`: no row of this order on the date (a
 * cancelled, held or paused row keeps its date), not a holiday, cutoff still ahead. Null when the
 * plan's weekdays cannot supply them.
 */
async function freePlanDays(tx: Q, order: Order, after: string, n: number, holidays: ReadonlyMap<string, HolidayDay>, cut: CutoffSettings): Promise<string[] | null> {
  const weekdays = await loadPlanDays(tx, order, { trial: "sendDays", weekdaysOnly: true });
  const taken = new Set((await tx.select({ date: deliveries.deliveryDate }).from(deliveries).where(eq(deliveries.orderId, order.id))).map((r) => r.date));
  const now = Date.now();
  const { found } = await openPlanDays(after, n, {
    days: weekdays,
    maxPlanDays: 120,
    skip: (date) => taken.has(date) || holidays.has(date) || isCutoffPassed(cutoffAtFor(date, cut), now),
  });
  return found.length === n ? found : null;
}

/** What one added delivery holds: one eating day of tiffins, or every meal of a closed meal delivery. */
const unitsPerExtra = (order: Order, sourceUnits: number) => (isQuantityOrder(order) ? sourceUnits : Math.max(1, order.persons));

/** Ordinary scheduled deliveries standing in for `source`. Never make-ups. A meal replacement takes a copy of the choices. */
async function insertExtras(tx: Tx, order: Order, source: { id: bigint; tiffinUnits: number }, dates: string[], cut: CutoffSettings): Promise<void> {
  const meals = isQuantityOrder(order);
  const made = await tx.insert(deliveries).values(dates.map((date) => ({
    orderId: order.id,
    deliveryDate: date,
    status: "scheduled" as const,
    cutoffAt: cutoffAtFor(date, cut),
    tiffinUnits: unitsPerExtra(order, source.tiffinUnits),
    coversDates: meals ? null : [date],
    holidayExtraForDeliveryId: source.id,
    organizationId: order.organizationId,
  }))).returning({ id: deliveries.id, date: deliveries.deliveryDate });
  if (meals) for (const e of made) await carryPicks(tx, source.id, e.id, e.date, { keepSource: true });
}

/**
 * Closes every scheduled, not-yet-delivered delivery of this order that sits on a holiday of its
 * organization (today or later): the row is paused and tagged, no pause budget is charged, and
 * one ordinary delivery per eating day is added after the plan's last delivery. A trial, a plan
 * whose next days belong to the customer's next plan, and a plan with no free day are closed too
 * but left for staff to place. Idempotent: a closed row is no longer scheduled. Caller owns the tx
 * and holds the order's advisory lock.
 */
export async function applyHolidaysToOrder(tx: Tx, order: Order, actorId: bigint | null): Promise<HolidayApplied[]> {
  if (!order.organizationId || isPlanClosed(order)) return [];
  const cut = cutoffSettingsFor(await getAppSettings(), await planFoodCategory(tx, order.planId));
  const now = Date.now();
  const holidays = await upcomingHolidays(tx, order.organizationId, zonedDateIso(now, cut.timezone));
  if (holidays.size === 0) return [];

  const hit = await tx.select().from(deliveries).where(and(
    eq(deliveries.orderId, order.id),
    eq(deliveries.status, "scheduled"),
    isNull(deliveries.mergedIntoDeliveryId),
    isNull(deliveries.holidayId),
    inArray(deliveries.deliveryDate, [...holidays.keys()]),
    sql`${deliveries.optimoCompletionStatus} is distinct from 'success'`,
  )).orderBy(asc(deliveries.deliveryDate));

  const applied: HolidayApplied[] = [];
  for (const row of hit) {
    const holiday = holidays.get(row.deliveryDate)!;
    const [paused] = await pauseRows(tx, [row.id], now, holiday.id);
    if (!paused) continue;

    const per = unitsPerExtra(order, row.tiffinUnits);
    let extraDates: string[] = [];
    let needsPlacing: string | null = null;
    if (row.tiffinUnits === 0) {
      // An emptied carrier: it holds no tiffin to add back.
    } else if (order.trialLength != null) {
      needsPlacing = "trial";
    } else if (row.tiffinUnits % per !== 0) {
      needsPlacing = "tiffin count does not divide by persons";
    } else {
      const [{ tail }] = await tx.select({ tail: sql<string>`max(${deliveries.deliveryDate})` }).from(deliveries)
        .where(and(eq(deliveries.orderId, order.id), ne(deliveries.status, "cancelled")));
      const dates = await freePlanDays(tx, order, tail, row.tiffinUnits / per, holidays, cut);
      const others = dates && order.userId != null ? await otherPlanDays(tx, { userId: order.userId, foodCategory: await planFoodCategory(tx, order.planId), excludeOrderId: order.id }) : null;
      const clash = dates && others ? dates.filter((d) => others.onTrip(d)) : [];
      if (!dates) needsPlacing = "no free delivery day found";
      else if (clash.length > 0) needsPlacing = `another plan runs on ${humanDate(clash[0]!)}`;
      else {
        await insertExtras(tx, order, row, dates, cut);
        extraDates = dates;
      }
    }

    await tx.insert(orderActivities).values({
      orderId: order.id, deliveryId: row.id, type: "note", createdBy: actorId, organizationId: order.organizationId,
      note: needsPlacing
        ? `Holiday (${holiday.name}): ${row.deliveryDate} closed. Extra day needs placing: ${needsPlacing}`
        : `Holiday (${holiday.name}): ${row.deliveryDate} closed${extraDates.length ? `, added ${extraDates.join(", ")}` : ""}`,
    });
    applied.push({ deliveryPublicId: row.publicId, routeSyncedAt: row.routeSyncedAt, date: row.deliveryDate, holidayId: holiday.id, holidayName: holiday.name, extraDates, needsPlacing });
  }
  return applied;
}

export type PlacementPreview = {
  /** Why the system did not place the day itself. */
  why: string;
  /** Days Place would use from the date asked; null when the plan's weekdays supply none. */
  days: string[] | null;
  /** Those days that another plan of the customer already holds, with that plan's start date. */
  clash: { date: string; planStart: string }[];
};

/**
 * What the automatic pass saw for a closed day, and where staff Place would put it: the same rules as
 * `applyHolidaysToOrder` and `placeHolidayExtras`, read-only. The auto pass looks after the plan's last
 * delivery, Place looks from `fromDate`.
 */
export async function previewPlacement(tx: Q, order: Order, tiffinUnits: number, fromDate: string): Promise<PlacementPreview> {
  const cut = cutoffSettingsFor(await getAppSettings(), await planFoodCategory(tx, order.planId));
  const holidays = await upcomingHolidays(tx, order.organizationId, zonedDateIso(Date.now(), cut.timezone));
  const per = unitsPerExtra(order, tiffinUnits);
  if (tiffinUnits % per !== 0) return { why: "The tiffin count does not divide by persons, so it cannot be placed automatically.", days: null, clash: [] };
  const n = tiffinUnits / per;
  const others = order.userId == null ? null : await otherPlanDays(tx, { userId: order.userId, foodCategory: await planFoodCategory(tx, order.planId), excludeOrderId: order.id });
  const clashOf = (days: string[]) => days.flatMap((date) => { const planStart = others?.onTrip(date); return planStart ? [{ date, planStart }] : []; });

  const days = await freePlanDays(tx, order, addDaysIso(fromDate, -1), n, holidays, cut);
  const clash = days ? clashOf(days) : [];
  if (order.trialLength != null) return { why: "Trial: never placed automatically.", days, clash };

  const [{ tail }] = await tx.select({ tail: sql<string>`max(${deliveries.deliveryDate})` }).from(deliveries)
    .where(and(eq(deliveries.orderId, order.id), ne(deliveries.status, "cancelled")));
  const auto = await freePlanDays(tx, order, tail, n, holidays, cut);
  if (!auto) return { why: `No free delivery day after the plan's last delivery (${humanDate(tail)}).`, days, clash };
  const blocked = clashOf(auto);
  if (blocked.length > 0) {
    return { why: `The plan's next free days (${auto.map(humanDate).join(", ")}) fall on another plan of this customer that starts ${humanDate(blocked[0]!.planStart)}.`, days, clash };
  }
  return { why: "Nothing blocks it now; Place will add it.", days, clash };
}

/** An added day is "as the holiday left it" only while nothing about it changed: any doubt keeps it. */
async function extrasUntouched(tx: Tx, extras: Delivery[], per: number, now: number, meals: boolean): Promise<boolean> {
  if (extras.length === 0) return true;
  const plain = extras.every((e) => e.status === "scheduled" && e.mergedIntoDeliveryId == null && !isCutoffPassed(e.cutoffAt, now) && e.optimoCompletionStatus == null
    && e.tiffinUnits === per && (meals || (e.coversDates?.length === 1 && e.coversDates[0] === e.deliveryDate)) && !hasAddressOverride(e));
  if (!plain) return false;
  const ids = extras.map((e) => e.id);
  const touched = await Promise.all([
    tx.select({ id: deliveryMoves.id }).from(deliveryMoves).where(or(inArray(deliveryMoves.fromDeliveryId, ids), inArray(deliveryMoves.toDeliveryId, ids))).limit(1),
    tx.select({ id: deliveryCategorySwaps.id }).from(deliveryCategorySwaps).where(inArray(deliveryCategorySwaps.deliveryId, ids)).limit(1),
    tx.select({ id: deliveryExtraTiffins.id }).from(deliveryExtraTiffins).where(inArray(deliveryExtraTiffins.deliveryId, ids)).limit(1),
    // A meal choice that differs from what the closure copied was made by someone since. Automatic counts don't count.
    tx.select({ id: deliveryDishPicks.id }).from(deliveryDishPicks)
      .where(and(inArray(deliveryDishPicks.deliveryId, ids), ne(deliveryDishPicks.quantity, sql`coalesce(${deliveryDishPicks.copiedQuantity}, 0)`))).limit(1),
  ]);
  return touched.every((r) => r.length === 0);
}

/**
 * Reverses one holiday for one order. A closed day goes back on the schedule only when its own
 * cutoff is ahead and its added days are exactly as the holiday left them (they are then
 * deleted). A row with extra days that cannot be taken back keeps them and becomes a plain hold
 * (tag cleared). A row with no extra day that cannot be restored is still owed its tiffin: it stays
 * paused and tagged, so it stays in the staff queue (`owed`). An emptied carrier (0 tiffins) goes
 * back on the schedule silently. A row closed some other way (a hold tagged after the fact) only
 * loses the label.
 */
export async function undoHolidayForOrder(tx: Tx, orderId: bigint, holidayId: bigint, actorId: bigint | null): Promise<HolidayUndone> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { restored: [], left: [], owed: [], stops: [] };
  const sources = await tx.select().from(deliveries)
    .where(and(eq(deliveries.orderId, orderId), eq(deliveries.holidayId, holidayId))).orderBy(asc(deliveries.deliveryDate));
  const now = Date.now();
  const out: HolidayUndone = { restored: [], left: [], owed: [], stops: [] };

  for (const source of sources) {
    if (source.status !== "paused") {
      await tx.update(deliveries).set({ holidayId: null }).where(eq(deliveries.id, source.id));
      if (source.status !== "cancelled") out.left.push(source.deliveryDate);
      continue;
    }
    if (source.tiffinUnits === 0) {
      await tx.update(deliveries).set({ status: "scheduled", holidayId: null }).where(eq(deliveries.id, source.id));
      continue;
    }
    const extras = await tx.select().from(deliveries).where(eq(deliveries.holidayExtraForDeliveryId, source.id));
    const whole = extras.length === 0 || extras.reduce((n, e) => n + e.tiffinUnits, 0) === source.tiffinUnits;
    if (!isCutoffPassed(source.cutoffAt, now) && whole && (await extrasUntouched(tx, extras, unitsPerExtra(order, source.tiffinUnits), now, isQuantityOrder(order)))) {
      if (extras.length > 0) await tx.delete(deliveries).where(inArray(deliveries.id, extras.map((e) => e.id)));
      await tx.update(deliveries).set({ status: "scheduled", holidayId: null }).where(eq(deliveries.id, source.id));
      await tx.insert(orderActivities).values({
        orderId, deliveryId: source.id, type: "note", createdBy: actorId, organizationId: order.organizationId,
        note: `Holiday removed: ${source.deliveryDate} is back on`,
      });
      out.restored.push(source.deliveryDate);
      out.stops.push(...extras.map((e) => ({ publicId: e.publicId, routeSyncedAt: e.routeSyncedAt })));
    } else if (extras.length === 0) {
      out.owed.push(source.deliveryDate);
    } else {
      await tx.update(deliveries).set({ status: "skipped", holidayId: null }).where(eq(deliveries.id, source.id));
      await tx.insert(orderActivities).values({
        orderId, deliveryId: source.id, type: "note", createdBy: actorId, organizationId: order.organizationId,
        note: `Holiday removed: ${source.deliveryDate} keeps its added day (${extras.map((e) => e.deliveryDate).sort().join(", ")})`,
      });
      out.left.push(source.deliveryDate);
    }
  }
  return out;
}

/**
 * Staff place the day(s) of a closed row the system could not place itself, on the first free
 * plan weekdays on or after `fromDate`. No other-plan check: staff chose the date knowing the
 * customer's plans. A paused holiday row qualifies, and so does a held (skipped) row tagged after the
 * fact, as long as its tiffins are still on it: the normal Move refuses a trial, so this is staff's only tool.
 */
export async function placeHolidayExtras(tx: Tx, order: Order, sourceId: bigint, fromDate: string, actorId: bigint | null): Promise<string[]> {
  const cut = cutoffSettingsFor(await getAppSettings(), await planFoodCategory(tx, order.planId));
  const today = appTodayIso(cut.timezone);
  if (!isRealDate(fromDate)) throw new ValidationError("Pick a valid date");
  if (fromDate < today) throw new ValidationError("Pick today or a later date");
  if (!inOrderStatuses(RUNNING, order.status)) throw new ValidationError(`Cannot add a delivery to an order that is ${order.status}`);
  const [source] = await tx.select().from(deliveries).where(and(
    eq(deliveries.id, sourceId),
    eq(deliveries.orderId, order.id),
    isNotNull(deliveries.holidayId),
    inArray(deliveries.status, ["paused", "skipped"]),
    not(MOVED_AWAY),
    not(HOLIDAY_DISMISSED),
  )).limit(1);
  if (!source || source.tiffinUnits === 0) throw new ValidationError("Nothing to place: this day already has its extra day, its tiffin was moved to another day, or it was dismissed");
  const per = unitsPerExtra(order, source.tiffinUnits);
  if (source.tiffinUnits % per !== 0) throw new ValidationError("This trip's tiffin count does not divide by persons, so it cannot be placed automatically");

  const holidays = await upcomingHolidays(tx, order.organizationId, today);
  const dates = await freePlanDays(tx, order, addDaysIso(fromDate, -1), source.tiffinUnits / per, holidays, cut);
  if (!dates) throw new ValidationError("No free delivery day found from that date");

  await insertExtras(tx, order, source, dates, cut);
  await tx.insert(orderActivities).values({
    orderId: order.id, deliveryId: source.id, type: "note", createdBy: actorId, organizationId: order.organizationId,
    note: `Holiday day ${source.deliveryDate} placed on ${dates.join(", ")}`,
  });
  return dates;
}

/** Caller holds the order lock (withOrderLock / lockOrder). */
export async function scheduleWrite(tx: Tx, order: Order, actorId: bigint | null, opts: { materialize?: boolean } = {}): Promise<HolidayApplied[]> {
  if (opts.materialize) await materializeDeliveries(tx, order);
  return applyHolidaysToOrder(tx, order, actorId);
}

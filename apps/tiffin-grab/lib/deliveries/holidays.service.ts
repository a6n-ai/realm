import { orgScope, type Visible } from "@/lib/tenant/org-scope";
import { MOVED_AWAY } from "@/lib/deliveries/row-state";
import { appTodayIso } from "@/lib/dates/today";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { ENDED, ONGOING, RUNNING, inOrderStatuses } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, not, sql } from "drizzle-orm";
import { dedupeKeyStartsWith } from "@/lib/notifications/dedupe-prefix";
import { deliveryState, engineStatus, sentKeysWithPrefix } from "@/lib/relay/delivery-state";
import { HOLIDAY_MAX_DAYS } from "@/lib/deliveries/holiday-limits";
import { emailViaRelay } from "@/lib/runtime/env";
import { db, type Tx } from "@/db/client";
import { deliveries, holidays, notificationOutbox, orderActivities, orders, organization, plans, relayOutbox, users } from "@/db/schema";
import { humanDate } from "@/lib/deliveries/view";
import { enqueueNotification } from "@/lib/notifications/enqueue";
import { orderTemplateVars } from "@/lib/notifications/events";
import { notificationTables } from "@/lib/notifications/tables";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { cutoffAtFor, cutoffSettingsFor } from "@/lib/settings/cutoff-hour";
import { getDefaultOrgId } from "../services/organizations.service";
import { removeStopsBestEffort, type OptimoSyncedRow } from "../optimoroute/stops";
import { applyHolidaysToOrder, placeHolidayExtras, previewPlacement, undoHolidayForOrder, type HolidayApplied, type HolidayUndone } from "./holiday-apply";
import { HOLIDAY_DISMISSED, HOLIDAY_DISMISSED_NOTE } from "./pause-state";
import { addDaysIso, daysBetween, isRealDate } from "@foundry/commons/util/dates";
import { lockOrder } from "../orders/order-lock";

const log = createLogger("holidays.service");
const sources = alias(deliveries, "holiday_sources");
const NAME_MAX = 60;

type Holiday = typeof holidays.$inferSelect;
type Order = typeof orders.$inferSelect;

export type HolidayPreview = { affected: number; onRoute: number; delivered: number };
export type HolidayRun = { closed: number; needsPlacing: number; failed: string[]; removedFromRoute: number };
export type HolidayRow = { publicId: string; date: string; name: string; organizationId: string; organizationName: string; closed: number; declaredBy: string | null; createdAt: number };
export type NeedsPlacingRow = {
  deliveryPublicId: string; date: string; holidayPublicId: string; holidayName: string;
  orderPublicId: string; orderCode: string; customerName: string; tiffins: number;
  /** A trial: never auto-placed. */
  trial: boolean;
  /** A hold tagged after the fact (the day already passed). */
  held: boolean;
  /** Why the automatic pass left it. */
  why: string;
  /** Where Place would put it from `minDate`; null when the plan has no free weekday in reach. */
  canGo: string[] | null;
  /** Days of `canGo` that another plan of the customer already holds. */
  clash: string[];
  /** First day the customer's cutoff still allows; the Place picker starts here. */
  minDate: string;
  /** The closure notice sent to this customer for this day; null when none was queued. */
  mail: { status: string; error: string | null } | null;
};

function cleanName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new ValidationError("Give the holiday a name");
  if (name.length > NAME_MAX) throw new ValidationError(`Keep the name under ${NAME_MAX} characters`);
  // The name goes into customer emails unescaped, so markup is refused rather than escaped (the app renders it via React).
  if (/[<>]/.test(name)) throw new ValidationError("Holiday names cannot contain < or >");
  return name;
}

function assertRealDate(date: string): void {
  // Server action input is only typed, not checked: an array would pass the pattern.
  if (typeof date !== "string" || !isRealDate(date)) throw new ValidationError("Pick a date");
}

async function assertOrgVisible(organizationId: string, visible: Visible): Promise<void> {
  if (visible !== "all" && !visible.includes(organizationId)) throw new NotFoundError("Organization not found");
  // "all" still has to name a real organization: same error as one the caller cannot see, not a foreign-key failure.
  const [found] = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId)).limit(1);
  if (!found) throw new NotFoundError("Organization not found");
}

const scope = (visible: Visible) => (orgScope(holidays.organizationId, visible));
const sees = (visible: Visible) => visible === "all" || visible.length > 0;

async function today(): Promise<string> {
  return appTodayIso((await getAppSettings()).timezone);
}

async function scopedHoliday(publicId: string, visible: Visible): Promise<Holiday> {
  if (!sees(visible)) throw new NotFoundError("Holiday not found");
  const [holiday] = await db.select().from(holidays).where(and(eq(holidays.publicId, publicId), scope(visible))).limit(1);
  if (!holiday) throw new NotFoundError("Holiday not found");
  return holiday;
}

/** Scheduled trips on that date for that organization, split by how far along they are. */
export async function previewHoliday(input: { organizationId: string; date: string }, visible: Visible): Promise<HolidayPreview> {
  await assertOrgVisible(input.organizationId, visible);
  const rows = await db.select({ routeSyncedAt: deliveries.routeSyncedAt, completion: deliveries.optimoCompletionStatus })
    .from(deliveries).innerJoin(orders, eq(deliveries.orderId, orders.id))
    .where(and(
      eq(orders.organizationId, input.organizationId), orderStatusIn(ONGOING),
      eq(deliveries.deliveryDate, input.date), eq(deliveries.status, "scheduled"), isNull(deliveries.mergedIntoDeliveryId),
    ));
  const live = rows.filter((r) => r.completion !== "success");
  return { affected: live.length, onRoute: live.filter((r) => r.routeSyncedAt != null).length, delivered: rows.length - live.length };
}

const joinDays = (days: string[]) => (days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0]!);

/**
 * One notice per order, however many days were closed. A single day is keyed by its holiday; several are keyed by the
 * order with the first and last day, which is what `wasTold` reads.
 */
async function announceDeclared(tx: Tx, order: Order, declared: Holiday[], own: HolidayApplied[]): Promise<void> {
  const holiday = declared.find((h) => h.id === own[0]!.holidayId)!;
  const added = own.flatMap((a) => a.extraDates);
  const waiting = own.some((a) => a.needsPlacing != null);
  // An emptied carrier holds no tiffin: there is nothing to tell the customer.
  if (added.length === 0 && !waiting) return;
  const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, order.userId!)).limit(1);
  const many = own.length > 1;
  const date = joinDays(own.map((a) => humanDate(a.date)));
  let movedTo = many ? "Our team will place them" : "Our team will place it";
  let lastDate = "";
  let outcome = `Our kitchen is closed on ${date}. Our team will place ${many ? "those tiffins on new days" : "that tiffin on a new day"}.`;
  if (!waiting) {
    const [{ last }] = await tx.select({ last: sql<string | null>`max(${deliveries.deliveryDate})` }).from(deliveries)
      .where(and(eq(deliveries.orderId, order.id), eq(deliveries.status, "scheduled")));
    movedTo = added.map(humanDate).join(", ");
    lastDate = last ? humanDate(last) : movedTo;
    outcome = `${many ? "Your tiffins for those days are" : "Your tiffin for that day is"} added back at the end of your plan (${movedTo}). Your plan now ends ${lastDate}.`;
  }
  else if (added.length > 0) {
    movedTo = `${added.map(humanDate).join(", ")}; our team will place the rest`;
    outcome = `Our kitchen is closed on ${date}. Some tiffins are added back at the end of your plan (${movedTo}).`;
  }
  if (many && !waiting) outcome = `Our kitchen is closed on ${date}. ${outcome}`;
  // The mail's lead already says when the kitchen is closed, and two long date lists are unreadable.
  if (own.length > 3) {
    outcome = !waiting
      ? `Your tiffins are added back at the end of your plan, on ${added.length} days from ${humanDate(added[0]!)} to ${humanDate(added.at(-1)!)}. Your plan now ends ${lastDate}.`
      : added.length > 0
        ? "Some of your tiffins are added back at the end of your plan, and our team will place the rest."
        : "Our team will place those tiffins on new days.";
  }
  const [first, last] = [own[0]!.date, own.at(-1)!.date];
  // The stored templates print `date` in the email subject and in-app title, so a long list is summed up.
  // A count between two days stays true when the days are not one unbroken closure.
  const shortDate = own.length > 3 ? `${own.length} of your delivery days between ${humanDate(first)} and ${humanDate(last)}` : date;
  await enqueueNotification(tx, {
    event: "holiday_declared",
    recipientId: order.userId!,
    title: `Closed on ${shortDate}: ${holiday.name}`,
    body: outcome,
    href: "/me/deliveries",
    data: { order: orderTemplateVars(order.deploymentId, user?.name, { holidayName: holiday.name, date: shortDate, movedTo, lastDate, outcome }) },
    dedupeKey: many ? `holiday:${order.publicId}:${holiday.publicId}:${first}:${last}` : `holiday:${holiday.publicId}:${order.publicId}`,
  });
}

/** Whether this order's customer was sent a closure notice covering the holiday's date. */
async function wasTold(tx: Tx, orderPublicId: string, holiday: Holiday): Promise<boolean> {
  const outbox = notificationTables.notificationOutbox;
  const keys = async (prefix: string): Promise<string[]> => emailViaRelay()
    ? [...(await sentKeysWithPrefix(prefix))]
    : (await tx.select({ key: outbox.dedupeKey }).from(outbox).where(dedupeKeyStartsWith(prefix))).map((r) => r.key!);
  if ((await keys(`holiday:${holiday.publicId}:${orderPublicId}:`)).length > 0) return true;
  return (await keys(`holiday:${orderPublicId}:`)).some((key) => {
    const [, , , first, last] = key.split(":");
    return first! <= holiday.date && holiday.date <= last!;
  });
}

async function announceRemoved(tx: Tx, orderId: bigint, holiday: Holiday, undone: HolidayUndone): Promise<void> {
  const [order] = await tx.select({ userId: orders.userId, code: orders.deploymentId, publicId: orders.publicId }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || order.userId == null) return;
  // Only a customer who was told about the closure hears about the reopening.
  if (!(await wasTold(tx, order.publicId, holiday))) return;
  const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, order.userId)).limit(1);
  const date = humanDate(holiday.date);
  // The days the holiday added for this order's closed date that are still there (undo removes them when it restores the day).
  const extras = await tx.select({ date: deliveries.deliveryDate }).from(deliveries)
    .innerJoin(sources, eq(deliveries.holidayExtraForDeliveryId, sources.id))
    .where(and(eq(sources.orderId, orderId), eq(sources.deliveryDate, holiday.date))).orderBy(asc(deliveries.deliveryDate));
  const lifted = `Our closure on ${date} has been lifted, but your delivery for that date is not going out.`;
  const outcome = undone.restored.length > 0
    ? `The kitchen is open on ${date} after all, so your delivery goes out that day and nothing is added at the end of your plan.`
    : undone.owed.length === 0 && extras.length > 0
      ? `${lifted} Your extra day on ${extras.map((e) => humanDate(e.date)).join(", ")} stays, so you keep every tiffin.`
      : `${lifted} Our team will place that tiffin on a new day.`;
  await enqueueNotification(tx, {
    event: "holiday_removed",
    recipientId: order.userId,
    title: `Update on ${date}`,
    body: outcome,
    href: "/me/deliveries",
    data: { order: orderTemplateVars(order.code, user?.name, { holidayName: holiday.name, date, outcome }) },
    dedupeKey: `holiday_removed:${holiday.publicId}:${order.publicId}`,
  });
}

/** The per-order loop a declare and a re-apply share. Safe to run again: closed rows are no longer scheduled, and the notice is deduped per order. */
async function applyToOrders(declared: Holiday[], actorId: bigint | null): Promise<HolidayRun> {
  const ids = new Set(declared.map((h) => h.id));
  const affected = await db.selectDistinct({ id: orders.id, code: orders.deploymentId })
    .from(deliveries).innerJoin(orders, eq(deliveries.orderId, orders.id))
    .where(and(
      eq(orders.organizationId, declared[0]!.organizationId), inArray(deliveries.deliveryDate, declared.map((h) => h.date)),
      eq(deliveries.status, "scheduled"), isNull(deliveries.holidayId),
    ));

  const run: HolidayRun = { closed: 0, needsPlacing: 0, failed: [], removedFromRoute: 0 };
  const stops: OptimoSyncedRow[] = [];
  for (const o of affected) {
    try {
      // One order per transaction: one plan failing must not roll the others back.
      const applied = await db.transaction(async (tx) => {
        await lockOrder(tx, o.id);
        const [order] = await tx.select().from(orders).where(eq(orders.id, o.id)).limit(1);
        if (!order) return [];
        const done = await applyHolidaysToOrder(tx, order, actorId);
        // The pass closes every upcoming holiday of the order, so the notice covers all it closed that was declared with
        // notices, not only the days asked for here: nothing else would ever announce them.
        if (order.userId != null && done.length > 0) {
          const told = await tx.select().from(holidays).where(and(inArray(holidays.id, done.map((a) => a.holidayId)), isNotNull(holidays.notifiedAt)));
          const announce = done.filter((a) => told.some((h) => h.id === a.holidayId));
          if (announce.length > 0) await announceDeclared(tx, order, told, announce);
        }
        return done;
      });
      const own = applied.filter((a) => ids.has(a.holidayId));
      run.closed += own.length;
      run.needsPlacing += own.filter((a) => a.needsPlacing != null).length;
      stops.push(...applied.map((a) => ({ publicId: a.deliveryPublicId, routeSyncedAt: a.routeSyncedAt })));
    } catch (err) {
      log.error({ err, order: o.code }, "holiday apply failed");
      run.failed.push(o.code ?? String(o.id));
    }
  }
  run.removedFromRoute = (await removeStopsBestEffort(stops)).removed.length;
  return run;
}

function daysOf(from: string, to: string): string[] {
  assertRealDate(from);
  assertRealDate(to);
  if (to < from) throw new ValidationError("The end date is before the start date");
  const count = daysBetween(from, to) + 1;
  if (count > HOLIDAY_MAX_DAYS) throw new ValidationError(`A holiday can cover at most ${HOLIDAY_MAX_DAYS} days`);
  return Array.from({ length: count }, (_, i) => addDaysIso(from, i));
}

/**
 * Declares one holiday row per day from `date` to `endDate`. Every row is written before any order is touched, so a
 * tiffin moved off one closed day cannot land on another.
 */
export async function createHoliday(
  input: { organizationId: string; date: string; endDate?: string; name: string; notify: boolean; confirmToday?: boolean },
  actorId: bigint | null,
  visible: Visible,
): Promise<({ created: true; publicId: string; days: number; skipped: number } & HolidayRun) | { created: false; preview: HolidayPreview }> {
  await assertOrgVisible(input.organizationId, visible);
  const name = cleanName(input.name);
  const wanted = daysOf(input.date, input.endDate || input.date);
  const now = await today();
  if (input.date < now) throw new ValidationError("A holiday cannot be in the past");
  const taken = new Set((await db.select({ date: holidays.date }).from(holidays)
    .where(and(eq(holidays.organizationId, input.organizationId), inArray(holidays.date, wanted)))).map((h) => h.date));
  const fresh = wanted.filter((d) => !taken.has(d));
  const alreadyDeclared = wanted.length === 1 ? `${humanDate(input.date)} is already a holiday` : "Those days are already holidays. If some deliveries were not closed, use Re-apply.";
  if (fresh.length === 0) throw new ValidationError(alreadyDeclared);
  if (fresh.includes(now) && !input.confirmToday) return { created: false, preview: await previewHoliday({ organizationId: input.organizationId, date: now }, visible) };

  // The unique index is the real guard against two staff declaring at once.
  const declared = await db.insert(holidays)
    // notifiedAt is the "declared with notices" flag: set before any customer is closed, so a run that dies part-way still re-applies with notices.
    .values(fresh.map((date) => ({ organizationId: input.organizationId, date, name, createdBy: actorId, updatedBy: actorId, notifiedAt: input.notify ? Date.now() : null })))
    .onConflictDoNothing().returning();
  if (declared.length === 0) throw new ValidationError(alreadyDeclared);
  declared.sort((x, y) => x.date.localeCompare(y.date));

  return { created: true, publicId: declared[0]!.publicId, days: declared.length, skipped: wanted.length - declared.length, ...(await applyToOrders(declared, actorId)) };
}

/** Runs the declare's loop again for a holiday that stopped part-way, had failures, or missed an order. Customers are told only if the declare told customers. */
export async function reapplyHoliday(publicId: string, actorId: bigint | null, visible: Visible): Promise<HolidayRun> {
  const holiday = await scopedHoliday(publicId, visible);
  const now = await today();
  if (holiday.date < now) throw new ValidationError("A past holiday cannot be re-applied");
  // Every upcoming day of the organization, so one click finishes a range whose first run stopped part-way.
  const upcoming = await db.select().from(holidays).where(and(eq(holidays.organizationId, holiday.organizationId), gte(holidays.date, now)));
  return applyToOrders(upcoming, actorId);
}

export async function renameHoliday(publicId: string, rawName: string, actorId: bigint | null, visible: Visible): Promise<void> {
  if (!sees(visible)) throw new NotFoundError("Holiday not found");
  const updated = await db.update(holidays).set({ name: cleanName(rawName), updatedBy: actorId })
    .where(and(eq(holidays.publicId, publicId), scope(visible))).returning({ id: holidays.id });
  if (updated.length === 0) throw new NotFoundError("Holiday not found");
}

/**
 * Only before the holiday date. Each order is undone in its own locked transaction; an order that
 * fails is reported and the holiday row stays, so removing again finishes the job.
 */
export async function removeHoliday(publicId: string, actorId: bigint | null, visible: Visible): Promise<{ restored: number; left: number; failed: string[]; removed: boolean; stillOwed: number }> {
  const holiday = await scopedHoliday(publicId, visible);
  if (holiday.date <= (await today())) throw new ValidationError("Only a future holiday can be removed");
  // A day whose cutoff has passed cannot be put back on the schedule, so removal would strand its tiffin.
  const settings = await getAppSettings();
  if (isCutoffPassed(cutoffAtFor(holiday.date, cutoffSettingsFor(settings, null)), Date.now())) {
    throw new ValidationError(`This holiday can no longer be removed: the cutoff for ${humanDate(holiday.date)} has passed.`);
  }

  const tagged = await db.selectDistinct({ id: deliveries.orderId, code: orders.deploymentId })
    .from(deliveries).innerJoin(orders, eq(orders.id, deliveries.orderId)).where(eq(deliveries.holidayId, holiday.id));
  const out = { restored: 0, left: 0, failed: [] as string[], removed: false, stillOwed: 0 };
  const stops: OptimoSyncedRow[] = [];
  for (const o of tagged) {
    try {
      const undone = await db.transaction(async (tx) => {
        await lockOrder(tx, o.id);
        const res = await undoHolidayForOrder(tx, o.id, holiday.id, actorId);
        if (res.restored.length + res.left.length + res.owed.length > 0) await announceRemoved(tx, o.id, holiday, res);
        return res;
      });
      out.restored += undone.restored.length;
      out.left += undone.left.length;
      out.stillOwed += undone.owed.length;
      stops.push(...undone.stops);
    } catch (err) {
      log.error({ err, order: o.code }, "holiday undo failed");
      out.failed.push(o.code ?? String(o.id));
    }
  }
  // The added rows are gone from the database; take their stops off the route too.
  await removeStopsBestEffort(stops);
  // A day still owed keeps its tag, which blocks the delete: staff place it, then remove again.
  if (out.failed.length === 0 && out.stillOwed === 0) {
    try {
      await db.delete(holidays).where(eq(holidays.id, holiday.id));
      out.removed = true;
    } catch (err) {
      // A delivery was closed for this holiday after the loop read its list: the row stays until that one is undone too (remove again).
      const code = (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code;
      if (code !== "23503") throw err;
      log.error({ err, holiday: holiday.publicId }, "holiday delete blocked by a newly closed delivery");
    }
  }
  return out;
}

/** Staff place a closed day the system left waiting (a trial, or a plan with another plan right after it). */
export async function placeHolidayDay(deliveryPublicId: string, fromDate: string, actorId: bigint | null, visible: Visible): Promise<string[]> {
  if (!sees(visible)) throw new NotFoundError("Delivery not found");
  const [found] = await db.select({ id: deliveries.id, orderId: deliveries.orderId }).from(deliveries)
    .innerJoin(holidays, eq(holidays.id, deliveries.holidayId))
    .where(and(eq(deliveries.publicId, deliveryPublicId), scope(visible))).limit(1);
  if (!found) throw new NotFoundError("Delivery not found");
  const dates = await db.transaction(async (tx) => {
    await lockOrder(tx, found.orderId);
    const [order] = await tx.select().from(orders).where(eq(orders.id, found.orderId)).limit(1);
    if (!order) throw new NotFoundError("Delivery not found");
    return placeHolidayExtras(tx, order, found.id, fromDate, actorId);
  });
  return dates;
}

/**
 * Staff write a closed day off instead of placing it (a trial, a customer who does not want it):
 * it leaves Needs placing and Place refuses it. The activity note is the marker (HOLIDAY_DISMISSED).
 */
export async function dismissHolidayDay(deliveryPublicId: string, actorId: bigint | null, visible: Visible): Promise<void> {
  if (!sees(visible)) throw new NotFoundError("Delivery not found");
  const [found] = await db.select({ id: deliveries.id, orderId: deliveries.orderId }).from(deliveries)
    .innerJoin(holidays, eq(holidays.id, deliveries.holidayId))
    .where(and(eq(deliveries.publicId, deliveryPublicId), scope(visible))).limit(1);
  if (!found) throw new NotFoundError("Delivery not found");
  await db.transaction(async (tx) => {
    await lockOrder(tx, found.orderId);
    const [row] = await tx.select({ date: deliveries.deliveryDate, organizationId: deliveries.organizationId, holidayName: holidays.name })
      .from(deliveries).innerJoin(holidays, eq(holidays.id, deliveries.holidayId))
      .where(and(
        eq(deliveries.id, found.id), inArray(deliveries.status, ["paused", "skipped"]), gt(deliveries.tiffinUnits, 0),
        not(MOVED_AWAY), not(HOLIDAY_DISMISSED),
      )).limit(1);
    if (!row) throw new ValidationError("Nothing to dismiss: this day was already placed, moved or dismissed");
    await tx.insert(orderActivities).values({
      orderId: found.orderId, deliveryId: found.id, type: "note", createdBy: actorId, organizationId: row.organizationId,
      note: `${HOLIDAY_DISMISSED_NOTE} ${row.date} (${row.holidayName}) not placed`,
    });
  });
}

export type HolidayOutcome =
  | { kind: "placed"; dates: string[] }
  | { kind: "moved"; date: string; merged: boolean }
  | { kind: "needs_placing"; trial: boolean }
  | { kind: "dismissed" }
  | { kind: "back_on" }
  | { kind: "cancelled" };

export type HolidayClosedRow = {
  deliveryPublicId: string; orderPublicId: string; orderCode: string; customerName: string; tiffins: number; outcome: HolidayOutcome;
};

export type HolidayDetail = {
  holiday: Omit<HolidayRow, "closed"> & { notifiedAt: number | null };
  rows: HolidayClosedRow[];
  stats: { closed: number; placed: number; needsPlacing: number; dismissed: number; customers: number };
};

/** Where a closed day's tiffin went, from the links the holiday, Move and Place leave behind. */
export function holidayOutcome(r: {
  status: string; tiffinUnits: number; orderStatus: string; trial: boolean; dismissed: boolean;
  extraDates: string[]; makeupDate: string | null; mergedDate: string | null;
}): HolidayOutcome {
  if (r.extraDates.length > 0) return { kind: "placed", dates: r.extraDates.toSorted() };
  if (r.makeupDate) return { kind: "moved", date: r.makeupDate, merged: false };
  if (r.mergedDate) return { kind: "moved", date: r.mergedDate, merged: true };
  if (r.dismissed) return { kind: "dismissed" };
  if (r.status === "scheduled") return { kind: "back_on" };
  if (r.status === "cancelled" || inOrderStatuses(ENDED, r.orderStatus) || r.tiffinUnits === 0) return { kind: "cancelled" };
  return { kind: "needs_placing", trial: r.trial };
}

export async function getHolidayDetail(publicId: string, visible: Visible): Promise<HolidayDetail> {
  const holiday = await scopedHoliday(publicId, visible);
  const [[meta], rows] = await Promise.all([
    db.select({ organizationName: organization.name, declaredBy: users.name }).from(holidays)
      .innerJoin(organization, eq(organization.id, holidays.organizationId))
      .leftJoin(users, eq(users.id, holidays.createdBy))
      .where(eq(holidays.id, holiday.id)).limit(1),
    db.select({
      deliveryPublicId: deliveries.publicId, status: deliveries.status, tiffinUnits: deliveries.tiffinUnits,
      orderPublicId: orders.publicId, orderCode: orders.deploymentId, customerName: orders.fullName,
      orderStatus: orders.status, trialLength: orders.trialLength,
      dismissed: sql<boolean>`${HOLIDAY_DISMISSED}`,
      extraDates: sql<string[]>`coalesce((select array_agg(x.delivery_date::text order by x.delivery_date) from deliveries x where x.holiday_extra_for_delivery_id = ${deliveries.id}), '{}')`,
      makeupDate: sql<string | null>`(select min(m.delivery_date)::text from deliveries m where m.makeup_for_delivery_id = ${deliveries.id})`,
      mergedDate: sql<string | null>`(select t.delivery_date::text from deliveries t where t.id = ${deliveries.mergedIntoDeliveryId})`,
    }).from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .where(eq(deliveries.holidayId, holiday.id))
      .orderBy(asc(orders.fullName), asc(orders.deploymentId)),
  ]);
  const closed: HolidayClosedRow[] = rows.map((r) => ({
    deliveryPublicId: r.deliveryPublicId, orderPublicId: r.orderPublicId, orderCode: r.orderCode, customerName: r.customerName, tiffins: r.tiffinUnits,
    outcome: holidayOutcome({ ...r, trial: r.trialLength != null }),
  }));
  const count = (kind: HolidayOutcome["kind"]) => closed.filter((c) => c.outcome.kind === kind).length;
  return {
    holiday: {
      publicId: holiday.publicId, date: holiday.date, name: holiday.name, organizationId: holiday.organizationId,
      organizationName: meta?.organizationName ?? "", declaredBy: meta?.declaredBy ?? null, createdAt: holiday.createdAt, notifiedAt: holiday.notifiedAt,
    },
    rows: closed,
    stats: {
      closed: closed.length,
      placed: count("placed") + count("moved"),
      needsPlacing: count("needs_placing"),
      dismissed: count("dismissed"),
      customers: new Set(closed.map((c) => c.orderPublicId)).size,
    },
  };
}

export async function listHolidays(visible: Visible): Promise<HolidayRow[]> {
  if (!sees(visible)) return [];
  return db.select({
    publicId: holidays.publicId, date: holidays.date, name: holidays.name, organizationId: holidays.organizationId,
    organizationName: organization.name, createdAt: holidays.createdAt, declaredBy: users.name,
    closed: sql<number>`(select count(*)::int from ${deliveries} where ${deliveries.holidayId} = ${holidays.id})`,
  }).from(holidays)
    .innerJoin(organization, eq(organization.id, holidays.organizationId))
    .leftJoin(users, eq(users.id, holidays.createdBy))
    .where(scope(visible)).orderBy(desc(holidays.date));
}

/** Closed days whose tiffins have nowhere to go yet, on plans that are still running. */
export async function listNeedsPlacing(visible: Visible): Promise<NeedsPlacingRow[]> {
  if (!sees(visible)) return [];
  const rows = await db.select({
    deliveryPublicId: deliveries.publicId, date: deliveries.deliveryDate, status: deliveries.status, tiffins: deliveries.tiffinUnits,
    holidayPublicId: holidays.publicId, holidayName: holidays.name,
    orderPublicId: orders.publicId, orderCode: orders.deploymentId, customerName: orders.fullName, trialLength: orders.trialLength,
    userId: orders.userId, foodCategory: plans.foodCategory, order: orders,
  }).from(deliveries)
    .innerJoin(holidays, eq(holidays.id, deliveries.holidayId))
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(and(
      inArray(deliveries.status, ["paused", "skipped"]), gt(deliveries.tiffinUnits, 0), not(MOVED_AWAY), not(HOLIDAY_DISMISSED),
      orderStatusIn(RUNNING), scope(visible),
    ))
    .orderBy(desc(holidays.date), asc(orders.deploymentId));
  const [settings, now, todayIso] = [await getAppSettings(), Date.now(), await today()];
  const notices = await closureNotices(rows.flatMap((r) => (r.userId == null ? [] : [r.userId])));
  return Promise.all(rows.map(async ({ status, trialLength, userId, foodCategory, order, ...r }) => {
    const minDate = firstOpenDay(todayIso, cutoffSettingsFor(settings, foodCategory), now);
    const plan = await previewPlacement(db, order, r.tiffins, minDate).catch((err) => {
      log.error({ err, order: r.orderCode }, "placement preview failed");
      return { why: "Could not work out where it can go.", days: null, clash: [] };
    });
    return {
      ...r, minDate, trial: trialLength != null, held: status === "skipped",
      why: status === "skipped" && trialLength == null ? "Kitchen was closed that day; the tiffin is still held." : plan.why,
      canGo: plan.days, clash: plan.clash.map((c) => c.date),
      mail: notices.filter((n) => n.userId === userId).find((n) => noticeCovers(n.key, r.orderPublicId, r.holidayPublicId, r.date)) ?? null,
    };
  }));
}

/** `placeHolidayExtras` skips a day whose cutoff passed, so the picker must not offer one (a weekly cutoff can close a whole week). */
function firstOpenDay(from: string, cut: ReturnType<typeof cutoffSettingsFor>, now: number): string {
  let date = from;
  for (let i = 0; i < 28 && isCutoffPassed(cutoffAtFor(date, cut), now); i++) date = addDaysIso(date, 1);
  return date;
}

/** Closure notices to these customers with their delivery state: Relay's view wins over the local row, like the renewal reminders. */
async function closureNotices(userIds: bigint[]): Promise<{ userId: bigint; key: string; status: string; error: string | null }[]> {
  if (userIds.length === 0) return [];
  const engine = await db.select({ userId: notificationOutbox.recipientId, key: notificationOutbox.dedupeKey, status: notificationOutbox.status, error: notificationOutbox.lastError })
    .from(notificationOutbox).where(and(eq(notificationOutbox.event, "holiday_declared"), inArray(notificationOutbox.recipientId, userIds)));
  const local = await db.select({ userId: relayOutbox.recipientId, key: relayOutbox.idempotencyKey, status: relayOutbox.status, error: relayOutbox.lastError })
    .from(relayOutbox).where(and(eq(relayOutbox.event, "holiday_declared"), inArray(relayOutbox.recipientId, userIds)));
  const state = await deliveryState(local.map((r) => r.key));
  return [
    ...engine.flatMap((r) => (r.userId == null || r.key == null ? [] : [{ ...r, userId: r.userId, key: r.key }])),
    ...local.flatMap((r) => {
      if (r.userId == null) return [];
      const s = state.get(r.key);
      return [{ userId: r.userId, key: r.key, status: engineStatus(s?.status ?? r.status), error: s?.error ?? r.error }];
    }),
  ];
}

/** Keys: `holiday:<holiday>:<order>[:email]` for one day, `holiday:<order>:<holiday>:<first>:<last>[:email]` for several. */
function noticeCovers(key: string, orderPublicId: string, holidayPublicId: string, date: string): boolean {
  const [, a, b, first, last] = key.split(":");
  return a === orderPublicId ? first! <= date && date <= last! : a === holidayPublicId && b === orderPublicId;
}

/** Exactly the organizations createHoliday accepts for this caller; the default client first. */
export async function listDeclarableOrganizations(visible: Visible): Promise<{ id: string; name: string }[]> {
  if (!sees(visible)) return [];
  return db.select({ id: organization.id, name: organization.name }).from(organization)
    .where(orgScope(organization.id, visible))
    .orderBy(desc(organization.isDefaultLocation), asc(organization.name));
}

/** Banner data for the Labels and Dispatch day pages. Past holidays count: the day was closed. */
export async function holidaysOn(date: string, visible: Visible): Promise<{ name: string; organizationName: string }[]> {
  if (!sees(visible)) return [];
  return db.select({ name: holidays.name, organizationName: organization.name }).from(holidays)
    .innerJoin(organization, eq(organization.id, holidays.organizationId))
    .where(and(eq(holidays.date, date), scope(visible))).orderBy(asc(organization.name));
}

/** Date to name for the organizations this customer has plans with; drives the move sheet. */
export async function holidayNamesForUser(userId: bigint, from: string): Promise<Record<string, string>> {
  const rows = await db.selectDistinct({ date: holidays.date, name: holidays.name }).from(holidays)
    .innerJoin(orders, eq(orders.organizationId, holidays.organizationId))
    .where(and(eq(orders.userId, userId), gte(holidays.date, from)));
  return Object.fromEntries(rows.map((r) => [r.date, r.name]));
}

/** Date to name of the days a new checkout is closed. New orders are stamped with the default client. */
export async function checkoutHolidays(from: string): Promise<Record<string, string>> {
  const defaultId = await getDefaultOrgId();
  if (!defaultId) return {};
  const rows = await db.select({ date: holidays.date, name: holidays.name }).from(holidays)
    .where(and(eq(holidays.organizationId, defaultId), gte(holidays.date, from)));
  return Object.fromEntries(rows.map((r) => [r.date, r.name]));
}

/** Dates a new checkout cannot start on. */
export async function checkoutHolidayDates(from: string): Promise<string[]> {
  return Object.keys(await checkoutHolidays(from));
}

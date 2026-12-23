import { NotFoundError, ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { addDaysIso, daysBetween, isRealDate } from "@foundry/commons/util/dates";
import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { HOLIDAY_MAX_DAYS } from "@/lib/deliveries/holiday-limits";
import { humanDate } from "@/lib/deliveries/view";
import { ONGOING } from "@/lib/orders/status";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { cutoffAtFor, type CutoffSettings } from "@/lib/settings/cutoff-hour";
import { orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { Calendar } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { applyHolidays, placeHolidayExtras, undoHoliday, type HolidayApplied, type HolidayUndone } from "./holiday-apply";

const log = createLogger("holidays.service");
const NAME_MAX = 60;
/** Activity note that marks a holiday-closed day staff wrote off instead of placing. */
export const HOLIDAY_DISMISSED_NOTE = "Holiday day dismissed:";

export type HolidayRecord = typeof s.holidays.$inferSelect;
export type HolidayPreview = { affected: number; onRoute: number; delivered: number };
export type HolidayRun = { closed: number; needsPlacing: number; failed: string[]; stops: SyncedStop[] };

/** What the admin flows need beyond one order's facts: today's date, and the cutoff rules when there is no order to ask. */
export type HolidayAdminDeps = CalendarDeps & {
  today(now: number): Promise<string>;
  defaultCutoff(): Promise<CutoffSettings>;
};

/**
 * Customer notices ride the order's own commit (statements added with `cal.also`), so a closure and its notice land together or not at all;
 * the notice is deduped per order. Left out, nothing is announced.
 */
export type HolidayHooks = {
  declared?(cal: Calendar, applied: HolidayApplied[], notified: HolidayRecord[]): Promise<void> | void;
  removed?(cal: Calendar, holiday: HolidayRecord, undone: HolidayUndone): Promise<void> | void;
};

export function cleanName(raw: string): string {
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

export function daysOf(from: string, to: string): string[] {
  assertRealDate(from);
  assertRealDate(to);
  if (to < from) throw new ValidationError("The end date is before the start date");
  const count = daysBetween(from, to) + 1;
  if (count > HOLIDAY_MAX_DAYS) throw new ValidationError(`A holiday can cover at most ${HOLIDAY_MAX_DAYS} days`);
  return Array.from({ length: count }, (_, i) => addDaysIso(from, i));
}

const sees = (visible: Visible) => visible === "all" || visible.length > 0;

async function assertOrgVisible(db: Db, organizationId: string, visible: Visible): Promise<void> {
  if (visible !== "all" && !visible.includes(organizationId)) throw new NotFoundError("Organization not found");
  // "all" still has to name a real organization: same error as one the caller cannot see, not a foreign-key failure.
  const [found] = await db.select({ id: s.organization.id }).from(s.organization).where(eq(s.organization.id, organizationId)).limit(1);
  if (!found) throw new NotFoundError("Organization not found");
}

async function scopedHoliday(db: Db, id: string, visible: Visible): Promise<HolidayRecord> {
  if (!sees(visible)) throw new NotFoundError("Holiday not found");
  const [holiday] = await db.select().from(s.holidays).where(and(eq(s.holidays.id, id), orgScope(s.holidays.organizationId, visible))).limit(1);
  if (!holiday) throw new NotFoundError("Holiday not found");
  return holiday;
}

/** Scheduled trips on that date for that organization, split by how far along they are. */
export async function previewHoliday(db: Db, input: { organizationId: string; date: string }, visible: Visible): Promise<HolidayPreview> {
  await assertOrgVisible(db, input.organizationId, visible);
  const rows = await db.select({ routeSyncedAt: s.deliveries.routeSyncedAt, completion: s.deliveries.optimoCompletionStatus })
    .from(s.deliveries).innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(and(
      eq(s.orders.organizationId, input.organizationId), inArray(s.orders.status, [...ONGOING]),
      eq(s.deliveries.deliveryDate, input.date), eq(s.deliveries.status, "scheduled"), isNull(s.deliveries.mergedIntoDeliveryId),
    ));
  const live = rows.filter((r) => r.completion !== "success");
  return { affected: live.length, onRoute: live.filter((r) => r.routeSyncedAt != null).length, delivered: rows.length - live.length };
}

/** The per-order loop a declare and a re-apply share. Safe to run again: closed rows are no longer scheduled, and the notice is deduped per order. */
async function applyToOrders(db: Db, declared: HolidayRecord[], actorId: string | null, deps: CalendarDeps, hooks: HolidayHooks, now: number): Promise<HolidayRun> {
  const ids = new Set(declared.map((h) => h.id));
  const affected = await db.selectDistinct({ id: s.orders.id, code: s.orders.deploymentId })
    .from(s.deliveries).innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(and(
      eq(s.orders.organizationId, declared[0]!.organizationId), inArray(s.deliveries.deliveryDate, declared.map((h) => h.date)),
      eq(s.deliveries.status, "scheduled"), isNull(s.deliveries.holidayId),
    ));

  const run: HolidayRun = { closed: 0, needsPlacing: 0, failed: [], stops: [] };
  for (const o of affected) {
    try {
      // One order per commit: one plan failing must not roll the others back.
      const applied = await withOrderLock(o.id, async (still) => {
        const cal = await Calendar.load(db, o.id, now);
        if (!cal) return [];
        const done = await applyHolidays(cal, deps, actorId);
        // The pass closes every upcoming holiday of the order, so the notice covers all it closed that was declared with
        // notices, not only the days asked for here: nothing else would ever announce them.
        if (cal.order.userId != null && done.length > 0 && hooks.declared) {
          const told = await db.select().from(s.holidays).where(and(inArray(s.holidays.id, done.map((a) => a.holidayId)), isNotNull(s.holidays.notifiedAt)));
          const announce = done.filter((a) => told.some((h) => h.id === a.holidayId));
          if (announce.length > 0) await hooks.declared(cal, announce, told);
        }
        await cal.commit(still);
        return done;
      });
      const own = applied.filter((a) => ids.has(a.holidayId));
      run.closed += own.length;
      run.needsPlacing += own.filter((a) => a.needsPlacing != null).length;
      run.stops.push(...applied.map((a) => ({ publicId: a.deliveryId, routeSyncedAt: a.routeSyncedAt })));
    } catch (err) {
      log.error({ err, order: o.code }, "holiday apply failed");
      run.failed.push(o.code ?? o.id);
    }
  }
  return run;
}

/**
 * Declares one holiday row per day from `date` to `endDate`. Every row is written before any order is touched, so a tiffin moved off one
 * closed day cannot land on another.
 */
export async function createHoliday(
  db: Db,
  input: { organizationId: string; date: string; endDate?: string; name: string; notify: boolean; confirmToday?: boolean },
  actorId: string | null,
  visible: Visible,
  deps: HolidayAdminDeps,
  hooks: HolidayHooks = {},
  now = Date.now(),
): Promise<({ created: true; id: string; days: number; skipped: number } & HolidayRun) | { created: false; preview: HolidayPreview }> {
  await assertOrgVisible(db, input.organizationId, visible);
  const name = cleanName(input.name);
  const wanted = daysOf(input.date, input.endDate || input.date);
  const today = await deps.today(now);
  if (input.date < today) throw new ValidationError("A holiday cannot be in the past");
  const taken = new Set((await db.select({ date: s.holidays.date }).from(s.holidays)
    .where(and(eq(s.holidays.organizationId, input.organizationId), inArray(s.holidays.date, wanted)))).map((h) => h.date));
  const fresh = wanted.filter((d) => !taken.has(d));
  const alreadyDeclared = wanted.length === 1 ? `${humanDate(input.date)} is already a holiday` : "Those days are already holidays. If some deliveries were not closed, use Re-apply.";
  if (fresh.length === 0) throw new ValidationError(alreadyDeclared);
  if (fresh.includes(today) && !input.confirmToday) return { created: false, preview: await previewHoliday(db, { organizationId: input.organizationId, date: today }, visible) };

  // The unique index is the real guard against two staff declaring at once.
  const declared = await db.insert(s.holidays)
    // notifiedAt is the "declared with notices" flag: set before any customer is closed, so a run that dies part-way still re-applies with notices.
    .values(fresh.map((date) => ({ organizationId: input.organizationId, date, name, createdBy: actorId, updatedBy: actorId, notifiedAt: input.notify ? now : null })) as never)
    .onConflictDoNothing().returning();
  if (declared.length === 0) throw new ValidationError(alreadyDeclared);
  declared.sort((x, y) => x.date.localeCompare(y.date));

  return { created: true, id: declared[0]!.id, days: declared.length, skipped: wanted.length - declared.length, ...(await applyToOrders(db, declared, actorId, deps, hooks, now)) };
}

/** Runs the declare's loop again for a holiday that stopped part-way, had failures, or missed an order. Customers are told only if the declare told customers. */
export async function reapplyHoliday(db: Db, id: string, actorId: string | null, visible: Visible, deps: HolidayAdminDeps, hooks: HolidayHooks = {}, now = Date.now()): Promise<HolidayRun> {
  const holiday = await scopedHoliday(db, id, visible);
  const today = await deps.today(now);
  if (holiday.date < today) throw new ValidationError("A past holiday cannot be re-applied");
  // Every upcoming day of the organization, so one click finishes a range whose first run stopped part-way.
  const upcoming = await db.select().from(s.holidays).where(and(eq(s.holidays.organizationId, holiday.organizationId), gte(s.holidays.date, today)));
  return applyToOrders(db, upcoming, actorId, deps, hooks, now);
}

export async function renameHoliday(db: Db, id: string, rawName: string, actorId: string | null, visible: Visible): Promise<void> {
  if (!sees(visible)) throw new NotFoundError("Holiday not found");
  const updated = await db.update(s.holidays).set({ name: cleanName(rawName), updatedBy: actorId })
    .where(and(eq(s.holidays.id, id), orgScope(s.holidays.organizationId, visible))).returning({ id: s.holidays.id });
  if (updated.length === 0) throw new NotFoundError("Holiday not found");
}

/**
 * Only before the holiday date. Each order is undone in its own locked commit; an order that fails is reported and the holiday row stays,
 * so removing again finishes the job.
 */
export async function removeHoliday(db: Db, id: string, actorId: string | null, visible: Visible, deps: HolidayAdminDeps, hooks: HolidayHooks = {}, now = Date.now()): Promise<{ restored: number; left: number; failed: string[]; removed: boolean; stillOwed: number; stops: SyncedStop[] }> {
  const holiday = await scopedHoliday(db, id, visible);
  if (holiday.date <= (await deps.today(now))) throw new ValidationError("Only a future holiday can be removed");
  // A day whose cutoff has passed cannot be put back on the schedule, so removal would strand its tiffin.
  if (isCutoffPassed(cutoffAtFor(holiday.date, await deps.defaultCutoff()), now)) {
    throw new ValidationError(`This holiday can no longer be removed: the cutoff for ${humanDate(holiday.date)} has passed.`);
  }

  const tagged = await db.selectDistinct({ id: s.deliveries.orderId, code: s.orders.deploymentId })
    .from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(eq(s.deliveries.holidayId, holiday.id));
  const out = { restored: 0, left: 0, failed: [] as string[], removed: false, stillOwed: 0, stops: [] as SyncedStop[] };
  for (const o of tagged) {
    try {
      const undone = await withOrderLock(o.id, async (still) => {
        const cal = await Calendar.load(db, o.id, now);
        if (!cal) return { restored: [], left: [], owed: [], stops: [] } as HolidayUndone;
        const res = undoHoliday(cal, holiday.id, actorId);
        if (res.restored.length + res.left.length + res.owed.length > 0) await hooks.removed?.(cal, holiday, res);
        await cal.commit(still);
        return res;
      });
      out.restored += undone.restored.length;
      out.left += undone.left.length;
      out.stillOwed += undone.owed.length;
      out.stops.push(...undone.stops);
    } catch (err) {
      log.error({ err, order: o.code }, "holiday undo failed");
      out.failed.push(o.code ?? o.id);
    }
  }
  // A day still owed keeps its tag, which blocks the delete: staff place it, then remove again.
  if (out.failed.length === 0 && out.stillOwed === 0) {
    try {
      await db.delete(s.holidays).where(eq(s.holidays.id, holiday.id));
      out.removed = true;
    } catch (err) {
      // A delivery was closed for this holiday after the loop read its list: the row stays until that one is undone too (remove again).
      if (!/FOREIGN KEY/i.test(String((err as Error)?.message ?? "") + String((err as { cause?: { message?: string } })?.cause?.message ?? ""))) throw err;
      log.error({ err, holiday: holiday.id }, "holiday delete blocked by a newly closed delivery");
    }
  }
  return out;
}

async function closedDay(db: Db, deliveryId: string, visible: Visible): Promise<{ id: string; orderId: string }> {
  if (!sees(visible)) throw new NotFoundError("Delivery not found");
  const [found] = await db.select({ id: s.deliveries.id, orderId: s.deliveries.orderId }).from(s.deliveries)
    .innerJoin(s.holidays, eq(s.holidays.id, s.deliveries.holidayId))
    .where(and(eq(s.deliveries.id, deliveryId), orgScope(s.holidays.organizationId, visible))).limit(1);
  if (!found) throw new NotFoundError("Delivery not found");
  return found;
}

/** Staff place a closed day the system left waiting (a trial, or a plan with another plan right after it). */
export async function placeHolidayDay(db: Db, deliveryId: string, fromDate: string, actorId: string | null, visible: Visible, deps: CalendarDeps, now = Date.now()): Promise<string[]> {
  const found = await closedDay(db, deliveryId, visible);
  return withOrderLock(found.orderId, async (still) => {
    const cal = await Calendar.load(db, found.orderId, now);
    if (!cal) throw new NotFoundError("Delivery not found");
    const dates = await placeHolidayExtras(cal, deps, found.id, fromDate, actorId);
    await cal.commit(still);
    return dates;
  });
}

/**
 * Staff write a closed day off instead of placing it (a trial, a customer who does not want it): it leaves Needs placing and Place refuses
 * it. The activity note is the marker (the calendar loads it as `dismissed`).
 */
export async function dismissHolidayDay(db: Db, deliveryId: string, actorId: string | null, visible: Visible, now = Date.now()): Promise<void> {
  const found = await closedDay(db, deliveryId, visible);
  await withOrderLock(found.orderId, async (still) => {
    const cal = await Calendar.load(db, found.orderId, now);
    const row = cal?.get(found.id);
    if (!cal || !row || !(row.status === "paused" || row.status === "skipped") || row.tiffinUnits <= 0 || cal.movedAway(row.id) || cal.dismissed.has(row.id)) {
      throw new ValidationError("Nothing to dismiss: this day was already placed, moved or dismissed");
    }
    const [holiday] = await db.select({ name: s.holidays.name }).from(s.holidays).where(eq(s.holidays.id, row.holidayId!)).limit(1);
    cal.activity({ deliveryId: row.id, type: "note", createdBy: actorId, note: `${HOLIDAY_DISMISSED_NOTE} ${row.deliveryDate} (${holiday?.name ?? "holiday"}) not placed` });
    await cal.commit(still);
  });
}



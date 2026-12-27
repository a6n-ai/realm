import { ValidationError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { chargedDays } from "@/lib/deliveries/pause-charge";
import { dateCounts } from "@/lib/deliveries/schedule/coverage";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { RUNNING, inOrderStatuses } from "@/lib/orders/status";
import { PartialWeeklyDropError } from "@/lib/schedule/weekly";
import { Calendar, type DeliveryRow } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { applyHolidays, pauseRows, type HolidayApplied } from "./holiday-apply";
import { movePausedTiffinsToEnd } from "./pause-move";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const customerPaused = (r: Pick<DeliveryRow, "status" | "holidayId">) => r.status === "paused" && r.holidayId == null;

export function uniqueDates(dates: string[]): string[] {
  if (dates.length === 0) throw new ValidationError("Choose at least one delivery day");
  if (dates.some((d) => !ISO.test(d))) throw new ValidationError("Pause dates must be ISO YYYY-MM-DD");
  return [...new Set(dates)].sort();
}

export type CarrierRow = DeliveryRow & { movedAway: boolean };

/**
 * Each eating day → the trip that carries it. Weekend food rides Friday, so "pause Sat" is a day on Friday's row, never a row of its own.
 * A live row wins over a held or moved-away one on the same eating day. `eats` lists every eating day per row (a doubled-up day once per tiffin).
 */
export function carriersFor(cal: Calendar, from: string, until: string) {
  const earliest = addDaysIso(from, -7); // a trip carries days up to a week after its own date
  const rows: CarrierRow[] = [...cal.deliveries.values()]
    .filter((r) => r.deliveryDate >= earliest && r.deliveryDate <= until)
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))
    .map((r) => Object.assign({ ...r }, { movedAway: cal.movedAway(r.id) }));
  const eats = new Map<string, Map<string, number>>(rows.map((r) => [r.id, dateCounts(r, cal.extraDates(r.id))]));
  const rank = (r: CarrierRow) => (r.movedAway ? 2 : r.status === "scheduled" || r.status === "paused" ? 0 : 1);
  const byEat = new Map<string, CarrierRow>();
  for (const r of rows.toSorted((a, b) => rank(a) - rank(b))) for (const eat of eats.get(r.id)!.keys()) if (!byEat.has(eat)) byEat.set(eat, r);
  return { byEat, eats };
}

export function pauseUsage(cal: Calendar) {
  return { count: cal.pauses.length, daysUsed: cal.pauses.reduce((n, p) => n + chargedDays({ fromDate: p.fromDate, untilDate: p.untilDate, deliveryDates: p.deliveryDates, releasedDates: p.releasedDates ?? [] }), 0) };
}

/** Day-set pause budget. Does not use the one-open-pause guard: those rows are closed audit logs. */
export async function assertDaysPauseAllowed(cal: Calendar, deps: CalendarDeps, dates: string[]): Promise<void> {
  const limits = await deps.pauseLimits(cal.order);
  const usage = pauseUsage(cal);
  if (limits.maxPauses != null && usage.count >= limits.maxPauses) throw new ValidationError("pause limit reached");
  if (limits.maxPauseStretchDays != null && dates.length > limits.maxPauseStretchDays) throw new ValidationError("pause range too long");
  if (limits.maxPauseDaysTotal != null && usage.daysUsed + dates.length > limits.maxPauseDaysTotal) throw new ValidationError("pause days limit exceeded");
}

/**
 * Put paused days back on the same dates (null = every paused day still before cutoff), refunding them in the pause log. A paused day whose
 * tiffin was moved away has nothing left to resume: putting it back would deliver twice. Returns the dates put back, sorted; throws when none.
 */
export function releasePausedRows(cal: Calendar, wanted: string[] | null, actorId: string | null): string[] {
  const rows = [...cal.deliveries.values()].filter((r) => customerPaused(r) && !isCutoffPassed(r.cutoffAt, cal.now) && !cal.movedAway(r.id) && (!wanted || wanted.includes(r.deliveryDate)));
  if (rows.length === 0) throw new ValidationError("There are no paused days to resume for those dates");
  const back = new Set(rows.map((r) => r.deliveryDate));
  for (const r of rows) cal.update(r.id, { status: "scheduled" });
  for (const entry of cal.pauses) {
    const released = entry.releasedDates ?? [];
    const add = (entry.deliveryDates ?? []).filter((d) => back.has(d) && !released.includes(d));
    if (add.length) cal.updatePause(entry.id, { releasedDates: [...released, ...add] });
  }
  const dates = [...back].sort();
  cal.activity({ type: "resumed", note: dates.join(", "), createdBy: actorId });
  return dates;
}

export type PauseOutcome = {
  /** Every day that was paused: `whole` + `movedToEnd`. */
  paused: string[];
  /** Picked days that were not: `tooLate` + `stuck`. */
  skipped: string[];
  /** Days whose whole delivery stopped. */
  whole: string[];
  /** Days taken off a trip that still goes out; their tiffins went to the end of the plan. */
  movedToEnd: string[];
  /** Days whose delivery was no longer open (cutoff passed, already held or moved). */
  tooLate: string[];
  /** Days whose tiffin could not leave its trip, so it still goes out. */
  stuck: string[];
};

export type PauseResult = PauseOutcome & {
  /** Stops OptimoRoute still holds for what was paused: remove them after the commit. */
  oldStops: SyncedStop[];
  /** Stops to re-push after the moves of the tiffins that left a trip that still goes out. */
  refreshIds: string[];
};

/**
 * Pause specific upcoming delivery days. The audit row is closed immediately, so another pause is legal while these days are still paused.
 * Whole trips pause in one atomic commit; single eating days of a trip that keeps going out then each move to the end of the plan (one
 * commit per tiffin, like Move), and one that cannot move is given back to the budget and reported in `skipped`.
 */
export async function pauseDays(db: Db, orderId: string, dates: string[], actorId: string | null, deps: CalendarDeps, now = Date.now()): Promise<PauseResult> {
  const wanted = uniqueDates(dates);
  const core = await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) throw new ValidationError("Order not found");
    cal.source = deps.source ?? null;
    const order = cal.order;
    if (order.trialLength != null) throw new ValidationError("A trial can only have its dishes edited.");
    if (!inOrderStatuses(RUNNING, order.status)) throw new ValidationError(`Cannot pause an order that is ${order.status}`);
    cal.lapsePaused(now);
    const { byEat, eats } = carriersFor(cal, wanted[0]!, wanted.at(-1)!);
    if (wanted.some((d) => !byEat.has(d))) throw new ValidationError("That date is not a delivery on this plan");
    const open = (r: CarrierRow) => r.status === "scheduled" && !isCutoffPassed(r.cutoffAt, now) && !r.movedAway;
    const picked = new Map<string, { row: CarrierRow; days: string[] }>();
    for (const d of wanted) {
      const row = byEat.get(d)!;
      if (!open(row)) continue;
      (picked.get(row.id) ?? picked.set(row.id, { row, days: [] }).get(row.id)!).days.push(d);
    }
    if (picked.size === 0) throw new ValidationError("Cutoff has passed for those days");
    // Every eating day of the trip picked: the whole truck stops. Some of them: only those tiffins leave.
    const whole = [...picked.values()].filter((p) => p.days.length === eats.get(p.row.id)!.size);
    if (whole.length < picked.size && (await deps.isWeekly(order))) throw new PartialWeeklyDropError();
    const partial: { deliveryId: string; eat: string }[] = [];
    for (const p of picked.values()) {
      if (whole.includes(p)) continue;
      for (const eat of p.days) for (let i = 0; i < eats.get(p.row.id)!.get(eat)!; i++) partial.push({ deliveryId: p.row.id, eat });
    }
    const partialEats = [...new Set(partial.map((t) => t.eat))];
    // A whole trip spends its own date from the budget; a single eating day spends that day.
    await assertDaysPauseAllowed(cal, deps, [...whole.map((p) => p.row.deliveryDate), ...partialEats]);

    const updated = pauseRows(cal, whole.map((p) => p.row.id));
    if (updated.length === 0 && partial.length === 0) throw new ValidationError("Cutoff has passed for those days");
    // ponytail: a single eating day is logged by its own date, so it shares lapsedPauseDates with a trip dated the same day (Fri alone paused
    // off Friday's truck); a held Friday later reads as a lapsed pause. A `trip_date` on the log row if that ever bites.
    const logged = [...updated.map((r) => r.deliveryDate), ...partialEats].sort();
    const log = cal.insertPause({ fromDate: logged[0]!, untilDate: logged.at(-1)!, deliveryDates: logged, releasedDates: [], resumedAt: new Date(now), createdBy: actorId });
    const went = whole.filter((p) => updated.some((u) => u.id === p.row.id));
    const pausedEats = [...went.flatMap((p) => p.days), ...partialEats].sort();
    cal.activity({ type: "paused", note: pausedEats.join(", "), createdBy: actorId });
    await cal.commit(still);
    return {
      whole: went.flatMap((p) => p.days).sort(),
      movedToEnd: partialEats.toSorted(),
      paused: pausedEats,
      // Past cutoff by the time the server looked: say so rather than let the caller claim them.
      tooLate: wanted.filter((d) => !pausedEats.includes(d)),
      oldStops: went.map((p) => ({ publicId: p.row.publicId, routeSyncedAt: p.row.routeSyncedAt })),
      partial, logId: log.id,
    };
  });
  const { partial, logId, ...seen } = core;
  const base: PauseResult = { ...seen, skipped: seen.tooLate, stuck: [], refreshIds: [] };
  if (partial.length === 0) return base;

  const moved = await movePausedTiffinsToEnd(db, orderId, partial, actorId, deps, now);
  base.oldStops.push(...moved.oldStops);
  base.refreshIds.push(...moved.refreshIds);
  if (moved.failed.length === 0) return base;
  // A tiffin that could not leave its trip still goes out: give that day back to the budget.
  const back = [...new Set(moved.failed)].sort();
  await giveBack(db, orderId, logId, back, now);
  const without = (days: string[]) => days.filter((d) => !back.includes(d));
  return { ...base, paused: without(base.paused), movedToEnd: without(base.movedToEnd), skipped: [...base.skipped, ...back].sort(), stuck: back };
}

/** Marks `dates` released on one pause-log row, in its own locked commit (the moves ran after the pause commit). */
async function giveBack(db: Db, orderId: string, logId: string, dates: string[], now: number): Promise<void> {
  await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    const entry = cal?.pauses.find((p) => p.id === logId);
    if (!cal || !entry) return;
    cal.updatePause(logId, { releasedDates: [...(entry.releasedDates ?? []), ...dates] });
    await cal.commit(still);
  });
}

/** A resumed day that landed on a declared holiday and was closed again in the same step. */
export type ReclosedDay = { date: string; holidayName: string; placed: boolean };

export type ResumeResult = {
  resumed: string[];
  reclosed: ReclosedDay[];
  /** Stops to remove after the commit: days a holiday closed again, plus tiffins moved off the trip. */
  oldStops: SyncedStop[];
  /** Trip dates put back on the schedule: their stops are restored after the commit. */
  restoreDates: string[];
  refreshIds: string[];
};

/**
 * Put paused days back on the same dates ("all" is every paused day still before cutoff), plus the days a holiday closed again, so the caller can
 * say so instead of "nothing resumed". Eating days of a resumed trip the customer left paused move to the end of the plan afterwards.
 */
export async function releasePausedDaysDetailed(db: Db, orderId: string, dates: string[] | "all", actorId: string | null, deps: CalendarDeps, now = Date.now()): Promise<ResumeResult> {
  const picked = dates === "all" ? null : uniqueDates(dates);
  const eatsOfTrip = new Map<string, string[]>();
  const core = await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) throw new ValidationError("Order not found");
    cal.source = deps.source ?? null;
    if (!inOrderStatuses(RUNNING, cal.order.status)) throw new ValidationError(`Cannot resume an order that is ${cal.order.status}`);
    cal.lapsePaused(now);
    const stayPaused: { deliveryId: string; eat: string; trip: string }[] = [];
    // Picked eating days → the paused trips carrying them (Sat resumes Friday's truck).
    let wanted: string[] | null = null;
    if (picked) {
      const { byEat, eats } = carriersFor(cal, picked[0]!, picked.at(-1)!);
      const trips = new Map<string, CarrierRow>();
      for (const d of picked) {
        const row = byEat.get(d);
        if (row && customerPaused(row)) trips.set(row.deliveryDate, row);
      }
      wanted = trips.size ? [...trips.keys()] : picked;
      for (const row of trips.values()) {
        const counts = eats.get(row.id)!;
        eatsOfTrip.set(row.deliveryDate, [...counts.keys()]);
        for (const [eat, n] of counts) {
          if (picked.includes(eat)) continue;
          for (let i = 0; i < n; i++) stayPaused.push({ deliveryId: row.id, eat, trip: row.deliveryDate });
        }
      }
    }
    const released = releasePausedRows(cal, wanted, actorId);
    // A day resumed onto a declared holiday is closed again at once: free this time (the release refunded the pause day), with its extra day added.
    const applied: HolidayApplied[] = await applyHolidays(cal, deps, actorId);
    const closedAgain = new Set(applied.map((x) => x.date));
    const reclosed = applied.filter((x) => released.includes(x.date)).map((x) => ({ date: x.date, holidayName: x.holidayName, placed: x.needsPlacing == null }));
    const back = released.filter((d) => !closedAgain.has(d));
    const left = stayPaused.filter((t) => back.includes(t.trip));
    // The release refunded the whole trip; the days still paused spend the budget again, on the trip's own pause entry, so resuming one day
    // can never move the rest for free.
    const staying = [...new Set(left.map((t) => t.eat))];
    let chargedOn: string | null = null;
    if (staying.length) {
      const limits = await deps.pauseLimits(cal.order);
      if (limits.maxPauseDaysTotal != null && pauseUsage(cal).daysUsed + staying.length > limits.maxPauseDaysTotal) throw new ValidationError("pause days limit exceeded");
      // Only the trip's own day-set entry; a range pause (null delivery_dates) is charged by its span and never rewritten.
      const entry = [...cal.pauses].reverse().find((e) => e.deliveryDates != null && e.deliveryDates.some((d) => left.some((t) => t.trip === d)));
      if (entry) {
        cal.updatePause(entry.id, { deliveryDates: [...entry.deliveryDates!, ...staying] });
        chargedOn = entry.id;
      } else {
        const sorted = staying.toSorted();
        chargedOn = cal.insertPause({ fromDate: sorted[0]!, untilDate: sorted.at(-1)!, deliveryDates: sorted, releasedDates: [], resumedAt: new Date(now), createdBy: actorId }).id;
      }
    }
    await cal.commit(still);
    return {
      back, left, chargedOn, reclosed,
      closed: applied.filter((x) => x.routeSyncedAt != null).map((x) => ({ publicId: x.deliveryId, routeSyncedAt: x.routeSyncedAt })),
    };
  });

  const oldStops: SyncedStop[] = [...core.closed];
  const refreshIds: string[] = [];
  const { moved, failed } = core.left.length
    ? await movePausedTiffinsToEnd(db, orderId, core.left, actorId, deps, now).then((r) => { oldStops.push(...r.oldStops); refreshIds.push(...r.refreshIds); return r; })
    : { moved: [] as string[], failed: [] as string[] };
  // Still on the truck: that day was not paused after all.
  if (failed.length && core.chargedOn != null) await giveBack(db, orderId, core.chargedOn, [...new Set(failed)], now);
  // Say the eating days that came back, not the trip dates they ride on.
  const resumed = core.back.flatMap((d) => (eatsOfTrip.get(d) ?? [d]).filter((eat) => !moved.includes(eat))).sort();
  return { resumed, reclosed: core.reclosed, oldStops, restoreDates: core.back, refreshIds };
}

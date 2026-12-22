import { ValidationError, zonedDateIso } from "@foundry/commons";
import { addDaysIso, isRealDate } from "@foundry/commons/util/dates";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { hasAddressOverride } from "@/lib/deliveries/address-override";
import { openPlanDays } from "@/lib/deliveries/next-open-day";
import { humanDate } from "@/lib/deliveries/view";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { RUNNING, ENDED, inOrderStatuses } from "@/lib/orders/status";
import { cutoffAtFor, type CutoffSettings } from "@/lib/settings/cutoff-hour";
import type { Db } from "@/db/d1/client";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { Calendar, type DeliveryRow, type Holiday } from "./calendar";
import type { CalendarDeps, SyncedStop } from "./deps";
import { carryPicks } from "./moves";

export type HolidayApplied = {
  deliveryId: string;
  routeSyncedAt: number | null;
  date: string;
  holidayId: string;
  holidayName: string;
  /** Dates of the ordinary deliveries added at plan end; empty when staff must place the day. */
  extraDates: string[];
  /** Why nothing was added (shown to staff); null when the extra days were added. */
  needsPlacing: string | null;
};

/** `owed`: closed days undo could not restore that have no extra day. They stay tagged and in the staff queue. */
export type HolidayUndone = { restored: string[]; left: string[]; owed: string[]; stops: SyncedStop[] };

/**
 * The shared flip of a customer pause and a holiday: scheduled -> paused, rows that no longer qualify are dropped. A customer pause needs
 * the cutoff ahead. A holiday tags the row and closes the day whatever the hour, unless the driver already delivered it. Returns the rows flipped.
 */
export function pauseRows(cal: Calendar, ids: string[], holidayId: string | null = null): DeliveryRow[] {
  const out: DeliveryRow[] = [];
  for (const id of ids) {
    const r = cal.get(id);
    if (!r || r.status !== "scheduled") continue;
    if (holidayId == null ? isCutoffPassed(r.cutoffAt, cal.now) : r.optimoCompletionStatus === "success") continue;
    out.push({ ...r }); // the caller reads the row as it was
    cal.update(id, { status: "paused", ...(holidayId == null ? {} : { holidayId }) });
  }
  return out;
}

/** What one added delivery holds: one eating day of tiffins, or every meal of a closed meal delivery. */
const unitsPerExtra = (cal: Calendar, sourceUnits: number) => (isQuantityOrder(cal.order) ? sourceUnits : Math.max(1, cal.order.persons));

/**
 * The next `n` free plan weekdays strictly after `after`: no row of this order on the date (a cancelled, held or paused row keeps its date),
 * not a holiday, cutoff still ahead. Null when the plan's weekdays cannot supply them.
 */
async function freePlanDaysUpTo(cal: Calendar, deps: CalendarDeps, after: string, n: number, holidays: ReadonlyMap<string, Holiday>, cut: CutoffSettings): Promise<string[]> {
  const weekdays = await deps.planDays(cal.order, { trial: "sendDays", weekdaysOnly: true });
  const taken = new Set([...cal.deliveries.values()].map((r) => r.deliveryDate));
  const { found } = await openPlanDays(after, n, {
    days: weekdays,
    maxPlanDays: 120,
    skip: (date) => taken.has(date) || holidays.has(date) || isCutoffPassed(cutoffAtFor(date, cut), cal.now),
  });
  return found;
}

async function freePlanDays(cal: Calendar, deps: CalendarDeps, after: string, n: number, holidays: ReadonlyMap<string, Holiday>, cut: CutoffSettings): Promise<string[] | null> {
  const found = await freePlanDaysUpTo(cal, deps, after, n, holidays, cut);
  return found.length === n ? found : null;
}

/** Ordinary scheduled deliveries standing in for `source`. Never make-ups. A meal replacement takes a copy of the choices. */
async function insertExtras(cal: Calendar, deps: CalendarDeps, source: DeliveryRow, dates: string[], cut: CutoffSettings): Promise<void> {
  const meals = isQuantityOrder(cal.order);
  const env = meals ? await deps.moveEnv(cal.order) : null;
  for (const date of dates) {
    const e = cal.insert({ deliveryDate: date, status: "scheduled", cutoffAt: cutoffAtFor(date, cut), tiffinUnits: unitsPerExtra(cal, source.tiffinUnits), coversDates: meals ? null : [date], holidayExtraForDeliveryId: source.id });
    if (env) await carryPicks(cal, env, source.id, e.id, date, { keepSource: true });
  }
}

/**
 * Closes every scheduled, not-yet-delivered delivery of this order that sits on a holiday of its organization (today or later): the row is
 * paused and tagged, no pause budget is charged, and one ordinary delivery per eating day is added after the plan's last delivery. A trial,
 * a plan whose next days belong to the customer's next plan, and a plan with no free day are closed too but left for staff to place.
 * Idempotent: a closed row is no longer scheduled. Mutates `cal`; the caller commits (under the order lock).
 */
export async function applyHolidays(cal: Calendar, deps: CalendarDeps, actorId: string | null): Promise<HolidayApplied[]> {
  const order = cal.order;
  if (!order.organizationId || inOrderStatuses(ENDED, order.status)) return [];
  const cut = await deps.settings(order);
  const holidays = cal.holidaysFrom(zonedDateIso(cal.now, cut.timezone));
  if (holidays.size === 0) return [];

  const hit = [...cal.deliveries.values()]
    .filter((r) => r.status === "scheduled" && r.mergedIntoDeliveryId == null && r.holidayId == null && holidays.has(r.deliveryDate) && r.optimoCompletionStatus !== "success")
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));

  const applied: HolidayApplied[] = [];
  for (const row of hit) {
    const holiday = holidays.get(row.deliveryDate)!;
    const [paused] = pauseRows(cal, [row.id], holiday.id);
    if (!paused) continue;

    const per = unitsPerExtra(cal, row.tiffinUnits);
    let extraDates: string[] = [];
    let needsPlacing: string | null = null;
    if (row.tiffinUnits === 0) {
      // An emptied carrier: it holds no tiffin to add back.
    } else if (order.trialLength != null) {
      needsPlacing = "trial";
    } else if (row.tiffinUnits % per !== 0) {
      needsPlacing = "tiffin count does not divide by persons";
    } else {
      const tail = [...cal.deliveries.values()].filter((r) => r.status !== "cancelled").reduce((m, r) => (r.deliveryDate > m ? r.deliveryDate : m), "");
      const dates = await freePlanDays(cal, deps, tail, row.tiffinUnits / per, holidays, cut);
      const others = dates && order.userId != null ? await deps.otherPlans(order) : null;
      const clash = dates && others ? dates.filter((d) => others.onTrip(d)) : [];
      if (!dates) needsPlacing = "no free delivery day found";
      else if (clash.length > 0) needsPlacing = `another plan runs on ${humanDate(clash[0]!)}`;
      else {
        await insertExtras(cal, deps, row, dates, cut);
        extraDates = dates;
      }
    }

    cal.activity({
      deliveryId: row.id, type: "note", createdBy: actorId,
      note: needsPlacing
        ? `Holiday (${holiday.name}): ${row.deliveryDate} closed. Extra day needs placing: ${needsPlacing}`
        : `Holiday (${holiday.name}): ${row.deliveryDate} closed${extraDates.length ? `, added ${extraDates.join(", ")}` : ""}`,
    });
    applied.push({ deliveryId: row.id, routeSyncedAt: row.routeSyncedAt, date: row.deliveryDate, holidayId: holiday.id, holidayName: holiday.name, extraDates, needsPlacing });
  }
  return applied;
}

/** An added day is "as the holiday left it" only while nothing about it changed: any doubt keeps it. */
function extrasUntouched(cal: Calendar, extras: DeliveryRow[], per: number, meals: boolean): boolean {
  if (extras.length === 0) return true;
  const plain = extras.every((e) => e.status === "scheduled" && e.mergedIntoDeliveryId == null && !isCutoffPassed(e.cutoffAt, cal.now) && e.optimoCompletionStatus == null
    && e.tiffinUnits === per && (meals || (e.coversDates?.length === 1 && e.coversDates[0] === e.deliveryDate)) && !hasAddressOverride(e as never));
  if (!plain) return false;
  // A meal choice that differs from what the closure copied was made by someone since. Automatic counts don't count.
  return extras.every((e) => !cal.hasMove(e.id) && cal.swapsOf(e.id).length === 0 && cal.extraDates(e.id).length === 0 && cal.picksOf(e.id).every((p) => p.quantity === (p.copiedQuantity ?? 0)));
}

/**
 * Reverses one holiday for one order. A closed day goes back on the schedule only when its own cutoff is ahead and its added days are exactly
 * as the holiday left them (they are then deleted). A row with extra days that cannot be taken back keeps them and becomes a plain hold
 * (tag cleared). A row with no extra day that cannot be restored is still owed its tiffin: it stays paused and tagged, so it stays in the staff
 * queue (`owed`). An emptied carrier (0 tiffins) goes back on the schedule silently. A row closed some other way (a hold tagged after the fact)
 * only loses the label. Mutates `cal`; the caller commits.
 */
export function undoHoliday(cal: Calendar, holidayId: string, actorId: string | null): HolidayUndone {
  const out: HolidayUndone = { restored: [], left: [], owed: [], stops: [] };
  const sources = [...cal.deliveries.values()].filter((r) => r.holidayId === holidayId).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  for (const source of sources) {
    if (source.status !== "paused") {
      cal.update(source.id, { holidayId: null });
      if (source.status !== "cancelled") out.left.push(source.deliveryDate);
      continue;
    }
    if (source.tiffinUnits === 0) {
      cal.update(source.id, { status: "scheduled", holidayId: null });
      continue;
    }
    const extras = [...cal.deliveries.values()].filter((r) => r.holidayExtraForDeliveryId === source.id);
    const whole = extras.length === 0 || extras.reduce((n, e) => n + e.tiffinUnits, 0) === source.tiffinUnits;
    if (!isCutoffPassed(source.cutoffAt, cal.now) && whole && extrasUntouched(cal, extras, unitsPerExtra(cal, source.tiffinUnits), isQuantityOrder(cal.order))) {
      for (const e of extras) cal.remove(e.id);
      cal.update(source.id, { status: "scheduled", holidayId: null });
      cal.activity({ deliveryId: source.id, type: "note", createdBy: actorId, note: `Holiday removed: ${source.deliveryDate} is back on` });
      out.restored.push(source.deliveryDate);
      out.stops.push(...extras.map((e) => ({ publicId: e.publicId, routeSyncedAt: e.routeSyncedAt })));
    } else if (extras.length === 0) {
      out.owed.push(source.deliveryDate);
    } else {
      cal.update(source.id, { status: "skipped", holidayId: null });
      cal.activity({ deliveryId: source.id, type: "note", createdBy: actorId, note: `Holiday removed: ${source.deliveryDate} keeps its added day (${extras.map((e) => e.deliveryDate).sort().join(", ")})` });
      out.left.push(source.deliveryDate);
    }
  }
  return out;
}

/**
 * Staff place the day(s) of a closed row the system could not place itself, on the first free plan weekdays on or after `fromDate`. No
 * other-plan check: staff chose the date knowing the customer's plans. A paused holiday row qualifies, and so does a held (skipped) row tagged
 * after the fact, as long as its tiffins are still on it: the normal Move refuses a trial, so this is staff's only tool.
 */
export async function placeHolidayExtras(cal: Calendar, deps: CalendarDeps, sourceId: string, fromDate: string, actorId: string | null): Promise<string[]> {
  const order = cal.order;
  const cut = await deps.settings(order);
  const today = appTodayIso(cut.timezone, cal.now);
  if (!isRealDate(fromDate)) throw new ValidationError("Pick a valid date");
  if (fromDate < today) throw new ValidationError("Pick today or a later date");
  if (!inOrderStatuses(RUNNING, order.status)) throw new ValidationError(`Cannot add a delivery to an order that is ${order.status}`);
  const source = cal.get(sourceId);
  if (!source || source.holidayId == null || (source.status !== "paused" && source.status !== "skipped") || cal.movedAway(source.id) || cal.dismissed.has(source.id) || source.tiffinUnits === 0) {
    throw new ValidationError("Nothing to place: this day already has its extra day, its tiffin was moved to another day, or it was dismissed");
  }
  const per = unitsPerExtra(cal, source.tiffinUnits);
  if (source.tiffinUnits % per !== 0) throw new ValidationError("This trip's tiffin count does not divide by persons, so it cannot be placed automatically");

  const dates = await freePlanDays(cal, deps, addDaysIso(fromDate, -1), source.tiffinUnits / per, cal.holidaysFrom(today), cut);
  if (!dates) throw new ValidationError("No free delivery day found from that date");
  await insertExtras(cal, deps, source, dates, cut);
  cal.activity({ deliveryId: source.id, type: "note", createdBy: actorId, note: `Holiday day ${source.deliveryDate} placed on ${dates.join(", ")}` });
  return dates;
}

/** How many free days past the tiffins' own Place offers to start from. */
const PLACE_OPTIONS = 10;

export type PlacementPreview = {
  /** Why the system did not place the day itself. */
  why: string;
  /** Days Place would use from the date asked; null when the plan's weekdays supply none. */
  days: string[] | null;
  /** The next free plan days from the date asked (a few weeks' worth): the days staff may start Place from. */
  options: string[];
  /** Those days that another plan of the customer already holds, with that plan's start date. */
  clash: { date: string; planStart: string }[];
};

/**
 * What the automatic pass saw for a closed day, and where staff Place would put it: the same rules as `applyHolidays` and
 * `placeHolidayExtras`, read-only. The auto pass looks after the plan's last delivery, Place looks from `fromDate`.
 */
export async function previewPlacement(cal: Calendar, deps: CalendarDeps, tiffinUnits: number, fromDate: string): Promise<PlacementPreview> {
  const order = cal.order;
  const cut = await deps.settings(order);
  const holidays = cal.holidaysFrom(zonedDateIso(cal.now, cut.timezone));
  const per = unitsPerExtra(cal, tiffinUnits);
  if (tiffinUnits % per !== 0) return { why: "The tiffin count does not divide by persons, so it cannot be placed automatically.", days: null, options: [], clash: [] };
  const n = tiffinUnits / per;
  const others = order.userId == null ? null : await deps.otherPlans(order);
  const clashOf = (days: string[]) => days.flatMap((date) => { const planStart = others?.onTrip(date); return planStart ? [{ date, planStart }] : []; });

  const options = await freePlanDaysUpTo(cal, deps, addDaysIso(fromDate, -1), n + PLACE_OPTIONS, holidays, cut);
  const days = options.length >= n ? options.slice(0, n) : null;
  const clash = days ? clashOf(days) : [];
  if (order.trialLength != null) return { why: "Trial: never placed automatically.", days, options, clash };

  const tail = [...cal.deliveries.values()].filter((r) => r.status !== "cancelled").reduce((m, r) => (r.deliveryDate > m ? r.deliveryDate : m), "");
  const auto = await freePlanDays(cal, deps, tail, n, holidays, cut);
  if (!auto) return { why: `No free delivery day after the plan's last delivery (${humanDate(tail)}).`, days, options, clash };
  const blocked = clashOf(auto);
  if (blocked.length > 0) {
    return { why: `The plan's next free days (${auto.map(humanDate).join(", ")}) fall on another plan of this customer that starts ${humanDate(blocked[0]!.planStart)}.`, days, options, clash };
  }
  return { why: "Nothing blocks it now; Place will add it.", days, options, clash };
}

/** Each runs under the order's lock on a freshly loaded calendar and commits once. */
async function onCalendar<T>(db: Db, orderId: string, now: number, work: (cal: Calendar) => Promise<T>, empty: T): Promise<T> {
  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return empty;
    const out = await work(cal);
    await cal.commit(still);
    return out;
  });
}

export const applyHolidaysToOrder = (db: Db, orderId: string, deps: CalendarDeps, actorId: string | null, now = Date.now()) =>
  onCalendar(db, orderId, now, (cal) => applyHolidays(cal, deps, actorId), [] as HolidayApplied[]);

export const undoHolidayForOrder = (db: Db, orderId: string, holidayId: string, actorId: string | null, now = Date.now()) =>
  onCalendar(db, orderId, now, async (cal) => undoHoliday(cal, holidayId, actorId), { restored: [], left: [], owed: [], stops: [] } as HolidayUndone);

export const placeHolidayExtrasForOrder = (db: Db, orderId: string, deps: CalendarDeps, sourceId: string, fromDate: string, actorId: string | null, now = Date.now()) =>
  onCalendar(db, orderId, now, (cal) => placeHolidayExtras(cal, deps, sourceId, fromDate, actorId), [] as string[]);

export async function previewPlacementForOrder(db: Db, orderId: string, deps: CalendarDeps, tiffinUnits: number, fromDate: string, now = Date.now()): Promise<PlacementPreview | null> {
  const cal = await Calendar.load(db, orderId, now);
  return cal ? previewPlacement(cal, deps, tiffinUnits, fromDate) : null;
}

import { ValidationError } from "@foundry/commons";
import { addDaysIso, daysBetween } from "@foundry/commons/util/dates";
import { combinedCapError, countsToCoverage, coveredDates, dateCounts, mergeBlockReason, shiftTiffin, swapAppliesTo, tiffinTotal } from "@/lib/deliveries/schedule/coverage";
import { humanDate } from "@/lib/deliveries/view";
import { isQuantityOrder, weeklyUnitsOf } from "@/lib/orders/ordering";
import type { Calendar, DeliveryRow } from "./calendar";

/** What the moves need that is not the order's own calendar: read-only facts, resolved before or during the work. */
export type MoveEnv = {
  /** TEMPLATES[plan.planType].maxWeeksPerDelivery, null when the plan has no cap. */
  maxWeeksPerDelivery: number | null;
  /** App setting: most tiffins one delivery carries per person. */
  maxTiffinsPerTrip: number;
  /** App setting: how many days past the plan's last delivery a tiffin may be moved to. */
  moveWindowDays: number;
  /** Dishes on the released menu for the week of `date`, or null when that week isn't released. */
  listedDishes(date: string): Promise<string[] | null>;
};

type Moved = { id: string; merged: boolean; coversDates: string[] };

// A row that lands on a new day starts clean: its stop and completion belonged to the old day.
export const ROUTE_RESET = {
  routeDriverSerial: null, routeDriverName: null, routeStopNumber: null, routeSyncedAt: null, routeDate: null,
  optimoCompletionStatus: null, optimoCompletedAt: null, optimoCompletionNote: null,
} as const;

export function assertNotHoliday(cal: Calendar, date: string): void {
  const holiday = cal.holiday(date);
  if (holiday) throw new ValidationError(`Kitchen is closed on ${humanDate(date)}: ${holiday.name}`);
}

/**
 * Carries one delivery's applied swaps onto its replacement, so a per-day override survives the move. `resolveNullTo` is the
 * date a NULL for_date resolves to on the copy: the source's own date whenever the copy's differs.
 */
export function copyDeliverySwaps(cal: Calendar, fromId: string, toId: string, resolveNullTo?: string): void {
  cal.insertSwaps(toId, cal.swapsOf(fromId).map((r) => ({
    fromCategory: r.fromCategory, toCategory: r.toCategory, qtyFrom: r.qtyFrom, qtyTo: r.qtyTo, fromRow: r.fromRow, receiveTu: r.receiveTu,
    forDate: r.forDate ?? resolveNullTo ?? null,
  } as never)));
}

function dropDeliverySwapsForDate(cal: Calendar, deliveryId: string, tripDate: string, eatDate: string): void {
  cal.deleteSwaps(deliveryId, cal.swapsOf(deliveryId).filter((r) => swapAppliesTo(r.forDate, tripDate, eatDate)).map((r) => r.id));
}

/** Choices follow a moved delivery: those on the arrival week's menu are added to the target, all of them if it isn't released. */
export async function carryPicks(cal: Calendar, env: MoveEnv, fromId: string, toId: string, arrivalDate: string, opts: { keepSource?: boolean } = {}): Promise<void> {
  const listed = await env.listedDishes(arrivalDate);
  const target = new Map(cal.picksOf(toId).map((r) => [r.dishId, r]));
  if (target.size) cal.resetAuto(toId);
  for (const r of [...cal.picksOf(fromId)]) {
    if (!r.quantity || (listed && !listed.includes(r.dishId))) continue;
    const into = target.get(r.dishId);
    const copied = opts.keepSource ? (into?.copiedQuantity ?? 0) + r.quantity : (into?.copiedQuantity ?? null);
    if (into) cal.updatePick(into.id, { quantity: into.quantity + r.quantity, copiedQuantity: copied });
    else cal.insertPick(toId, { dishId: r.dishId, quantity: r.quantity, copiedQuantity: copied, organizationId: r.organizationId });
  }
  if (!opts.keepSource) cal.deletePicks(fromId);
}

/** A delivery that changes date keeps the choices on the new week's menu; automatic counts are worked out again. */
export async function retargetPicks(cal: Calendar, env: MoveEnv, deliveryId: string, arrivalDate: string): Promise<void> {
  const listed = await env.listedDishes(arrivalDate);
  const gone = listed ? cal.picksOf(deliveryId).filter((r) => !listed.includes(r.dishId)).map((r) => r.id) : [];
  if (gone.length) cal.deletePicks(deliveryId, gone);
  cal.resetAuto(deliveryId);
}

/**
 * A row whose tiffins all left (merged into another trip, or replaced by a make-up) still owns its date under
 * deliveries_order_date_unique. A move landing there revives it as a fresh, empty trip.
 */
function reviveIfEmptied(cal: Calendar, row: DeliveryRow, cutoffAt: number, meals = false): DeliveryRow {
  if (row.status === "scheduled") return row;
  const child = cal.makeupChildOf(row.id);
  if (row.mergedIntoDeliveryId == null && !child) return row;
  // The make-up keeps its tiffin but stops pointing here; delivery_moves still records the move and keeps it locked.
  if (child) cal.update(child.id, { makeupForDeliveryId: null });
  const revived = cal.update(row.id, { status: "scheduled", cutoffAt, mergedIntoDeliveryId: null, coversDates: meals ? null : [], tiffinUnits: 0, ...ROUTE_RESET });
  cal.setExtras(row.id, []);
  cal.deleteSwaps(row.id);
  return revived;
}

/**
 * A cancelled row carries nothing but still owns its date under deliveries_order_date_unique, so a plan trimmed early could never
 * use those days again. Drop it so the day takes a tiffin; one another row or a recorded move still points at stays.
 */
export function dropVoidRows(cal: Calendar, dates: string[]): Set<string> {
  const gone = [...cal.deliveries.values()].filter((r) => r.status === "cancelled" && dates.includes(r.deliveryDate) && !cal.pointedAt(r.id) && !cal.hasMove(r.id)).map((r) => r.id);
  for (const id of gone) cal.remove(id);
  return new Set(gone);
}

/** A meal delivery moves with its stored units and dish choices; combining adds both. No covered dates, no extras. */
async function moveMeals(cal: Calendar, env: MoveEnv, source: DeliveryRow, targetDate: string, targetCutoff: number, enforceCaps: boolean): Promise<Moved> {
  dropVoidRows(cal, [targetDate]);
  const found = cal.byDate(targetDate);
  const target = found && { ...reviveIfEmptied(cal, found, targetCutoff, true) };
  if (!target) {
    const inserted = cal.insert({ deliveryDate: targetDate, status: "scheduled", cutoffAt: targetCutoff, makeupForDeliveryId: source.id, tiffinUnits: source.tiffinUnits, coversDates: null });
    await carryPicks(cal, env, source.id, inserted.id, targetDate);
    return { id: inserted.id, merged: false, coversDates: [targetDate] };
  }
  if (target.status !== "scheduled") throw new ValidationError("You already have a delivery on that day");
  const units = target.tiffinUnits + source.tiffinUnits;
  if (enforceCaps) {
    const blocked = env.maxWeeksPerDelivery == null ? null : combinedCapError(units, weeklyUnitsOf(cal.order.unitsPerDelivery), env.maxWeeksPerDelivery);
    if (blocked) throw new ValidationError(blocked);
  }
  cal.update(target.id, { tiffinUnits: units, coversDates: null });
  await carryPicks(cal, env, source.id, target.id, targetDate);
  cal.update(source.id, { mergedIntoDeliveryId: target.id });
  return { id: target.id, merged: true, coversDates: [targetDate] };
}

/**
 * Moves a WHOLE trip onto `targetDate` (a delivery weekday): payment-shift, re-delivery, a single-tiffin reschedule. A SCHEDULED trip
 * already on targetDate takes the tiffins (units add, coverage unions); otherwise a make-up row is inserted. A single-tiffin trip moved
 * to another eat day (`eatingDateIso`) becomes that day's tiffin and takes that day's menu, so its old swaps stay behind.
 * `source` must be a copy taken before any change to the row: this reads its old values after writing.
 */
export async function moveTrip(
  cal: Calendar,
  env: MoveEnv,
  source: DeliveryRow,
  targetDate: string,
  targetCutoff: number,
  eatingDateIso: string | null,
  persons: number,
  enforceCaps = true,
  weekly = false,
): Promise<Moved> {
  assertNotHoliday(cal, targetDate);
  if (isQuantityOrder(cal.order)) return moveMeals(cal, env, source, targetDate, targetCutoff, enforceCaps);
  const own = coveredDates(source);
  // A weekly drop moves whole: its days keep their offset from the drop, so they follow it to the target.
  const shift = weekly ? daysBetween(source.deliveryDate, targetDate) : 0;
  const carried = weekly ? own.map((d) => addDaysIso(d, shift)) : eatingDateIso && own.length === 1 ? [eatingDateIso] : own;
  const relabel = !weekly && carried.length === 1 && own.length === 1 && carried[0] !== own[0];
  dropVoidRows(cal, [targetDate]);
  const found = cal.byDate(targetDate);
  const target = found && { ...reviveIfEmptied(cal, found, targetCutoff) };
  // Legacy rows (no covers_dates) keep their stored units: a bundled Friday must not drop to one day.
  const srcExtraDates = [...cal.extraDates(source.id)];
  const movingExtras = weekly ? srcExtraDates.map((d) => addDaysIso(d, shift)) : eatingDateIso && own.length === 1 ? srcExtraDates.map(() => eatingDateIso) : srcExtraDates;
  const explicit = (d: DeliveryRow, extraCount: number) => (d.coversDates ? (coveredDates(d).length + extraCount) * Math.max(1, persons) : d.tiffinUnits);
  // Swaps written for the trip's own date (NULL for_date) must follow the day they were for.
  const nullFollows = source.coversDates || eatingDateIso == null ? source.deliveryDate : eatingDateIso;

  if (!target) {
    const covers = carried;
    const inserted = cal.insert({
      deliveryDate: targetDate,
      status: "scheduled",
      cutoffAt: targetCutoff,
      makeupForDeliveryId: source.id,
      tiffinUnits: source.coversDates ? (covers.length + movingExtras.length) * Math.max(1, persons) : source.tiffinUnits,
      coversDates: source.coversDates || eatingDateIso ? covers : null,
    });
    cal.setExtras(inserted.id, movingExtras);
    cal.setExtras(source.id, []);
    if (!relabel && !weekly) copyDeliverySwaps(cal, source.id, inserted.id, source.coversDates ? source.deliveryDate : (eatingDateIso ?? undefined));
    return { id: inserted.id, merged: false, coversDates: covers };
  }

  if (target.status !== "scheduled") throw new ValidationError("You already have a delivery on that day");
  const incoming = new Map<string, number>();
  for (const c of [...carried, ...movingExtras]) incoming.set(c, (incoming.get(c) ?? 0) + 1);
  const targetExtras = [...cal.extraDates(target.id)];
  const blocked = enforceCaps || weekly ? mergeBlockReason(dateCounts(target, targetExtras), incoming, env.maxTiffinsPerTrip) : null;
  if (blocked) throw new ValidationError(blocked);
  const merged = new Map(dateCounts(target, targetExtras));
  for (const [k, v] of incoming) merged.set(k, (merged.get(k) ?? 0) + v);
  const { covers, extras } = countsToCoverage(merged);
  // Units add even when coverage overlaps (moving Wed's tiffin onto a Fri that already eats Fri): the customer paid for both
  // tiffins, the doubled day is recorded in delivery_extra_tiffins.
  cal.update(target.id, { tiffinUnits: explicit(source, srcExtraDates.length) + target.tiffinUnits, coversDates: covers });
  cal.setExtras(target.id, extras);
  cal.setExtras(source.id, []);
  if (!relabel) copyDeliverySwaps(cal, source.id, target.id, nullFollows);
  cal.update(source.id, { mergedIntoDeliveryId: target.id });
  return { id: target.id, merged: true, coversDates: covers };
}

/**
 * One tiffin leaves a trip that carries several: eaten on `fromEat`, it becomes a tiffin eaten on `toEat`, riding the trip on
 * `targetDate` (possibly the same trip) with that day's menu. The source keeps its status and every other tiffin. A source carrying only
 * this tiffin leaves no trail: onto an open day the row itself changes date; onto a scheduled trip it is left empty and the caller drops it.
 */
export function moveOneTiffin(
  cal: Calendar,
  source: DeliveryRow,
  fromEat: string,
  toEat: string,
  targetDate: string,
  targetCutoff: number,
  persons: number,
  maxPerTrip: number,
): { id: string; merged: boolean } {
  if (targetDate !== source.deliveryDate) assertNotHoliday(cal, targetDate);
  const per = Math.max(1, persons);
  const srcCounts = dateCounts(source, cal.extraDates(source.id));
  const writeCounts = (id: string, counts: Map<string, number>) => {
    const { covers, extras } = countsToCoverage(counts);
    cal.update(id, { coversDates: covers, tiffinUnits: tiffinTotal(counts) * per });
    cal.setExtras(id, extras);
  };
  const leftSource = shiftTiffin(srcCounts, fromEat, null);
  const dropSwaps = () => { if (!leftSource.has(fromEat)) dropDeliverySwapsForDate(cal, source.id, source.deliveryDate, fromEat); };

  if (targetDate === source.deliveryDate) {
    if (source.status !== "scheduled") throw new ValidationError("This delivery isn't going out. Pick another day.");
    writeCounts(source.id, shiftTiffin(srcCounts, fromEat, toEat));
    dropSwaps();
    return { id: source.id, merged: true };
  }

  dropVoidRows(cal, [targetDate]);
  const found = cal.byDate(targetDate);
  const target = found && { ...reviveIfEmptied(cal, found, targetCutoff) };
  let targetId: string;
  if (target) {
    if (target.status !== "scheduled" || target.mergedIntoDeliveryId) throw new ValidationError("You already have a delivery on that day");
    const targetCounts = dateCounts(target, cal.extraDates(target.id));
    const blocked = mergeBlockReason(targetCounts, new Map([[toEat, 1]]), maxPerTrip);
    if (blocked) throw new ValidationError(blocked);
    writeCounts(target.id, shiftTiffin(targetCounts, null, toEat));
    targetId = target.id;
  } else if (leftSource.size === 0) {
    cal.update(source.id, { deliveryDate: targetDate, cutoffAt: targetCutoff, coversDates: [toEat], tiffinUnits: per, ...ROUTE_RESET });
    dropSwaps();
    return { id: source.id, merged: false };
  } else {
    targetId = cal.insert({ deliveryDate: targetDate, status: "scheduled", cutoffAt: targetCutoff, tiffinUnits: per, coversDates: [toEat] }).id;
  }
  writeCounts(source.id, leftSource);
  dropSwaps();
  return { id: targetId, merged: !!target };
}

/**
 * A relocated tiffin merged onto another trip and left `row` carrying nothing. A make-up's original stays settled by pointing at the
 * new trip (unsettled, it would earn a second make-up). The row itself goes, unless a move ledger entry or a merged source still hangs
 * off it: then it stays as a settled source showing only the days its own tiffins left from.
 */
export function dropEmptiedCarrier(cal: Calendar, row: DeliveryRow, targetId: string): boolean {
  if (row.makeupForDeliveryId != null) {
    cal.update(row.id, { makeupForDeliveryId: null });
    if (row.makeupForDeliveryId !== targetId) cal.update(row.makeupForDeliveryId, { mergedIntoDeliveryId: targetId });
  }
  const left = cal.movesFrom(row.id);
  const pointed = [...cal.deliveries.values()].some((r) => r.mergedIntoDeliveryId === row.id);
  if (left.length === 0 && !pointed) {
    cal.remove(row.id);
    return true;
  }
  const ownDays = [...new Set(left.flatMap((m) => (m.fromEatDate ? [m.fromEatDate] : [])))].sort();
  cal.update(row.id, { status: "skipped", mergedIntoDeliveryId: targetId, coversDates: ownDays, tiffinUnits: 0 });
  return false;
}

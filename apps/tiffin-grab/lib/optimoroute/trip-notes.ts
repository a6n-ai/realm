import { asc, inArray } from "drizzle-orm";
import { parseIsoDateUtc } from "@foundry/commons";
import { db } from "@/db/client";
import { deliveryCategorySwaps } from "@/db/schema";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras";
import { resolveTripDay, swapsForDay, weekLoader } from "@/lib/menu/trip-meals";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal";
import type { DayDeliveryRow } from "@/lib/deliveries/day-deliveries";
import { dishNames, readMealCounts } from "@/lib/menu/meal-picks.service";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { DAY_NAMES } from "@foundry/commons/util/dates";

const dayName = (iso: string) => DAY_NAMES[parseIsoDateUtc(iso).getUTCDay()]!;

export type TripDetail = {
  covered: string[];
  units: number;
  /** Tiffins beyond one per person: what makes the stop take longer at the door. */
  extraTiffins: number;
  coverage: string | null;
  /** One "Tue: Dal, Rice" line per covered day; null unless the trip carries several days. */
  dishLines: string[];
};

/** Coverage is worth telling the driver whenever the stop is more than one tiffin per person.
 * `doubledDates` calls out a day carrying a moved-in tiffin on top of its own — e.g. "(Fri x2)" —
 * since "5 tiffins" alone hides that one box needs double the portion for that day. */
export function coverageLine(covered: string[], units: number, doubledDates: readonly string[] = []): string {
  const days = covered.length > 1 ? `Covers ${covered.map(dayName).join(" + ")} · ` : "";
  const counts = new Map<string, number>();
  for (const d of doubledDates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const flags = [...counts.entries()].map(([date, extra]) => `${dayName(date)} x${extra + 1}`);
  const flag = flags.length ? ` (${flags.join(", ")})` : "";
  return `${days}${units} tiffin${units === 1 ? "" : "s"}${flag}`;
}

/** The stop's notes: unit (the geocoded address leaves it out), the label's driver note, then coverage and dishes. */
export function stopNotes(unit: string | null | undefined, driverNote: string | null, trip: Pick<TripDetail, "coverage" | "dishLines">): string {
  return [unit?.trim() && `Unit ${unit.trim()}`, driverNote, trip.coverage, ...trip.dishLines].filter(Boolean).join("\n");
}

export function tripDetail(row: DayDeliveryRow, extraDates: readonly string[] = []): Omit<TripDetail, "dishLines"> {
  const units = row.delivery.tiffinUnits;
  // A meal plan counts meals: they ride one stop and none of them is an extra tiffin.
  if (isQuantityOrder(row.order)) return { covered: [row.delivery.deliveryDate], units, extraTiffins: 0, coverage: `${units} meal${units === 1 ? "" : "s"}` };
  const covered = coveredDates(row.delivery);
  const extraTiffins = Math.max(0, units - row.order.persons);
  return { covered, units, extraTiffins, coverage: covered.length > 1 || extraTiffins > 0 ? coverageLine(covered, units, extraDates) : null };
}

/** One "Dal x3" line per dish, in menu order; nothing while the week has no menu. */
async function mealDishLines(rows: DayDeliveryRow[]): Promise<Map<bigint, string[]>> {
  const reads = [...(await readMealCounts(rows.map((r) => r.delivery.id))).values()];
  const names = await dishNames(reads.flatMap((r) => r.meals.map((m) => m.dishId)));
  return new Map(reads.map((r) => [r.deliveryId, r.state === "no-menu" ? [] : r.meals.map((m) => `${names.get(m.dishId)} x${m.chosen + m.auto}`)]));
}

/** Per-day dishes cost a menu resolution per day, so only multi-day trips pay for them. Meal plans always list theirs. */
export async function loadTripDetails(rows: DayDeliveryRow[]): Promise<Map<bigint, TripDetail>> {
  const out = new Map<bigint, TripDetail>();
  const extrasById = await loadExtraDates(db, rows.map((r) => r.delivery.id));
  const multi = rows.filter((r) => coveredDates(r.delivery).length > 1);
  const swaps = multi.length === 0
    ? []
    : await db
        .select({ deliveryId: deliveryCategorySwaps.deliveryId, forDate: deliveryCategorySwaps.forDate, fromCategory: deliveryCategorySwaps.fromCategory, toCategory: deliveryCategorySwaps.toCategory, qtyFrom: deliveryCategorySwaps.qtyFrom, qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, receiveTu: deliveryCategorySwaps.receiveTu })
        .from(deliveryCategorySwaps)
        .where(inArray(deliveryCategorySwaps.deliveryId, multi.map((r) => r.delivery.id)))
        .orderBy(asc(deliveryCategorySwaps.id));
  const loadWeek = weekLoader();
  // One per call: every stop on the day shares its menu, plan and meal-size lookups.
  const mealCache = createMealResolveCache();
  const mealLines = await mealDishLines(rows.filter((r) => isQuantityOrder(r.order)));

  for (const row of rows) {
    const extraDates = extrasById.get(row.delivery.id) ?? [];
    const base = tripDetail(row, extraDates);
    const dishLines: string[] = mealLines.get(row.delivery.id) ?? [];
    if (base.covered.length > 1) {
      for (const date of base.covered) {
        const week = await loadWeek(date, row.foodCategory, row.planType);
        if (!week) continue;
        // Person 1 stands for the order: a stop note is a heads-up, the labels carry every person's pick.
        const resolved = await resolveTripDay(row.order, week, date, 1, swapsForDay(swaps, row.delivery, date), mealCache);
        const names = resolved.flatMap((c) => c.picks.map((p) => p.name));
        const extraCount = extraDates.filter((d) => d === date).length;
        const suffix = extraCount > 0 ? ` x${extraCount + 1}` : "";
        if (names.length) dishLines.push(`${dayName(date)}${suffix}: ${names.join(", ")}`);
      }
    }
    out.set(row.delivery.id, { ...base, dishLines });
  }
  return out;
}

import { asc, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveryCategorySwaps } from "@/db/schema";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras";
import { resolveTripDay, swapsForDay, weekLoader } from "@/lib/menu/trip-meals";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal";
import type { DayDeliveryRow } from "@/lib/deliveries/day-deliveries";
import { dishNames, readMealCounts } from "@/lib/menu/meal-picks.service";
import { isQuantityOrder } from "@/lib/orders/ordering";

export { coverageLine, stopNotes, tripDetail, type TripDetail } from "./trip-notes.pure";
import { dayName, tripDetail, type TripDetail } from "./trip-notes.pure";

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

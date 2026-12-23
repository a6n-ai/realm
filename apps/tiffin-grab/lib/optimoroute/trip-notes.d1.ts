import { asc, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { deliveryCategorySwaps } from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import type { DayDeliveryRow } from "@/lib/deliveries/day-deliveries.d1";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras.d1";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { chunks } from "@/lib/menu/batch.d1";
import { dishNames, readMealCounts } from "@/lib/menu/meal-picks.service.d1";
import { createMealResolveCache } from "@/lib/menu/resolve-delivery-meal.d1";
import { resolveTripDay, swapsForDay, weekLoader } from "@/lib/menu/trip-meals.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { dayName, tripDetail, type TripDetail } from "./trip-notes.pure";

/** One "Dal x3" line per dish, in menu order; nothing while the week has no menu. */
async function mealDishLines(db: Db, deps: CalendarDeps, rows: DayDeliveryRow[]): Promise<Map<string, string[]>> {
  const reads = [...(await readMealCounts(db, deps, { kind: "staff", userId: "", visible: "all", canWrite: false }, rows.map((r) => r.delivery.id))).values()];
  const names = await dishNames(db, reads.flatMap((r) => r.meals.map((m) => m.dishId)));
  return new Map(reads.map((r) => [r.deliveryId, r.state === "no-menu" ? [] : r.meals.map((m) => `${names.get(m.dishId)} x${m.chosen + m.auto}`)]));
}

/** Per-day dishes cost a menu resolution per day, so only multi-day trips pay for them. Meal plans always list theirs. */
export async function loadTripDetailsD1(db: Db, deps: CalendarDeps, rows: DayDeliveryRow[]): Promise<Map<string, TripDetail>> {
  const out = new Map<string, TripDetail>();
  const extrasById = await loadExtraDates(db, rows.map((r) => r.delivery.id));
  const multi = rows.filter((r) => coveredDates(r.delivery).length > 1);
  const swaps = [];
  for (const part of chunks(multi.map((r) => r.delivery.id))) {
    swaps.push(...await db
      .select({ deliveryId: deliveryCategorySwaps.deliveryId, forDate: deliveryCategorySwaps.forDate, fromCategory: deliveryCategorySwaps.fromCategory, toCategory: deliveryCategorySwaps.toCategory, qtyFrom: deliveryCategorySwaps.qtyFrom, qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, receiveTu: deliveryCategorySwaps.receiveTu })
      .from(deliveryCategorySwaps)
      .where(inArray(deliveryCategorySwaps.deliveryId, part))
      .orderBy(asc(deliveryCategorySwaps.id)));
  }
  const loadWeek = weekLoader(db);
  // One per call: every stop on the day shares its menu, plan and meal-size lookups.
  const mealCache = createMealResolveCache(db);
  const mealLines = await mealDishLines(db, deps, rows.filter((r) => isQuantityOrder(r.order)));

  for (const row of rows) {
    const extraDates = extrasById.get(row.delivery.id) ?? [];
    const base = tripDetail(row, extraDates);
    const dishLines: string[] = mealLines.get(row.delivery.id) ?? [];
    if (base.covered.length > 1) {
      for (const date of base.covered) {
        const week = await loadWeek(date, row.foodCategory, row.planType);
        if (!week) continue;
        // Person 1 stands for the order: a stop note is a heads-up, the labels carry every person's pick.
        const resolved = await resolveTripDay(db, row.order, week, date, 1, swapsForDay(swaps, row.delivery, date), mealCache);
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

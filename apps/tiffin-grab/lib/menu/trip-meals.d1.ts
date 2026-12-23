// Per-covered-day meal resolution for a trip: a carried day gets only its own for_date swaps.
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { getReleasedWeek } from "@/lib/menu/menu.d1";
import { resolveDeliveryMeal, type MealResolveCache, type ResolvedCategory } from "@/lib/menu/resolve-delivery-meal.d1";
import { applySwapsToCounts, type SwapRow } from "@/lib/menu/swap-rules";
import { weekStartFor } from "@/lib/menu/week";

export { ROW_CONCURRENCY, forLabelFor, swapsForDay } from "./trip-meals.pure";

type Order = { id: string; planId: string; mealSizeId: string; categoryCounts: Record<string, number> | null };

export function weekLoader(db: Db) {
  const cache = new Map<string, ReturnType<typeof getReleasedWeek>>();
  return (dateIso: string, foodCategory: string, template: PlanType) => {
    const ws = weekStartFor(dateIso, template);
    const key = `${ws}:${foodCategory}`;
    if (!cache.has(key)) cache.set(key, getReleasedWeek(db, ws, foodCategory));
    return cache.get(key)!;
  };
}

export async function resolveTripDay(
  db: Db,
  order: Order,
  week: { id: string; weekStart: string },
  dateIso: string,
  person: number,
  daySwaps: SwapRow[],
  cache?: MealResolveCache,
): Promise<ResolvedCategory[]> {
  const day = weekdayKey(parseIsoDateUtc(dateIso)) as DayOfWeek;
  return resolveDeliveryMeal(
    db,
    { id: order.id, planId: order.planId, mealSizeId: order.mealSizeId, categoryCounts: applySwapsToCounts(order.categoryCounts ?? {}, daySwaps) },
    week,
    day,
    person,
    null,
    { forDate: dateIso, swaps: daySwaps, cache },
  );
}

// Per-covered-day meal resolution for a trip: a carried day gets only its own for_date swaps.
import { weekdayKey, parseIsoDateUtc } from "@foundry/commons";
import type { PlanType } from "@/db/schema/enums";
import { weekStartFor } from "@/lib/menu/week";
import { menuService } from "@/lib/menu/menu.service";
import { type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { resolveDeliveryMeal, type MealResolveCache, type ResolvedCategory } from "@/lib/menu/resolve-delivery-meal";
import { applySwapsToCounts, type SwapRow } from "@/lib/menu/swap-rules";

export { ROW_CONCURRENCY, forLabelFor, swapsForDay } from "./trip-meals.pure";

type Order = { id: bigint; planId: bigint; mealSizeId: bigint; categoryCounts: Record<string, number> | null };

export function weekLoader() {
  const cache = new Map<string, ReturnType<typeof menuService.getReleasedWeek>>();
  return (dateIso: string, foodCategory: string, template: PlanType) => {
    const ws = weekStartFor(dateIso, template);
    const key = `${ws}:${foodCategory}`;
    if (!cache.has(key)) cache.set(key, menuService.getReleasedWeek(ws, foodCategory));
    return cache.get(key)!;
  };
}

export async function resolveTripDay(
  order: Order,
  week: { id: bigint; weekStart: string },
  dateIso: string,
  person: number,
  daySwaps: SwapRow[],
  cache?: MealResolveCache,
): Promise<ResolvedCategory[]> {
  const day = weekdayKey(parseIsoDateUtc(dateIso)) as DayOfWeek;
  return resolveDeliveryMeal(
    { id: order.id, planId: order.planId, mealSizeId: order.mealSizeId, categoryCounts: applySwapsToCounts(order.categoryCounts ?? {}, daySwaps) },
    week,
    day,
    person,
    null,
    { forDate: dateIso, swaps: daySwaps, cache },
  );
}

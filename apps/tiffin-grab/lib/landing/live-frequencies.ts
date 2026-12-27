import type { CatalogSnapshot } from "@/lib/catalog/types";

/**
 * The delivery schedules the public pricing page may offer: those of food categories that have a plan on sale.
 * HealthGrab's weekly schedule stays out of TiffinGrab's calculator until its plan is live.
 */
export function liveFrequencies<F extends Pick<CatalogSnapshot["frequencies"][number], "foodCategory" | "weekdays" | "mealStyle">>(frequencies: F[], plansOnSale: { foodCategory: string }[]): F[] {
  const categories = new Set(plansOnSale.map((p) => p.foodCategory));
  return frequencies.filter((f) => !f.mealStyle && f.weekdays != null && f.weekdays.length > 0 && categories.has(f.foodCategory));
}

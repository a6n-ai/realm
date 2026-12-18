import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { picksForDay, tiffinFoodCost, type CostRate } from "@/lib/analytics/food-cost";
import { deliveryPicks } from "@/lib/analytics/food-cost.service.pure";
import { getProfitabilityAssumptions } from "@/lib/analytics/profitability-settings.d1";
import { orderCosting } from "./meal-cost.pure";

/** Food cost of one tiffin per meal size: its composition at the category cost rates, or its cost price override. Null = unknown. */
export async function foodPerTiffinByMealSize(db: Db, ids: string[]): Promise<Map<string, { publicId: string; food: number | null }>> {
  const out = new Map<string, { publicId: string; food: number | null }>();
  if (ids.length === 0) return out;
  const idList = sql`(select value from json_each(${JSON.stringify(ids)}))`;
  const sizes = await db.select({ id: s.mealSizes.id, planId: s.mealSizes.planId, costPrice: s.mealSizes.costPrice }).from(s.mealSizes).where(sql`${s.mealSizes.id} in ${idList}`);
  if (sizes.length === 0) return out;
  const [items, rateRows, weekendRows] = await Promise.all([
    db
      .select({ mealSizeId: s.mealSizeItems.mealSizeId, category: s.mealSizeItems.category, planId: s.mealSizeItems.planId, tuAmount: s.mealSizeItems.tuAmount, sortOrder: s.mealSizeItems.sortOrder })
      .from(s.mealSizeItems)
      .where(sql`${s.mealSizeItems.mealSizeId} in (select value from json_each(${JSON.stringify(sizes.map((m) => m.id))}))`),
    db
      .select({ category: s.categoryCostRates.category, planId: s.categoryCostRates.planId, organizationId: s.categoryCostRates.organizationId, tu: s.categoryCostRates.tu, costBase: s.categoryCostRates.costBase, costPerTu: s.categoryCostRates.costPerTu })
      .from(s.categoryCostRates)
      .where(eq(s.categoryCostRates.active, true)),
    db.select({ key: s.dishCategories.key }).from(s.dishCategories).where(eq(s.dishCategories.weekend, true)),
  ]);
  const weekendCategories = new Set(weekendRows.map((r) => r.key));
  // The pure cost helpers type plan ids as bigint but only compare them, so D1's text ids work as they are.
  const rates = rateRows.map((r) => ({ ...r, tu: r.tu == null ? null : Number(r.tu), costBase: Number(r.costBase), costPerTu: Number(r.costPerTu) })) as unknown as CostRate[];
  for (const size of sizes) {
    if (size.costPrice != null) {
      out.set(size.id, { publicId: size.id, food: Number(size.costPrice) });
      continue;
    }
    const own = items.filter((i) => i.mealSizeId === size.id);
    if (own.length === 0 || rates.length === 0) {
      out.set(size.id, { publicId: size.id, food: null });
      continue;
    }
    // shortcut: global rates and no add-ons; quotes happen before an org or add-on cost is known, upgrade if clients get own rates.
    // shortcut: a quote prices every tiffin as a weekday one; upgrade if weekend tiffins are priced apart.
    const picks = picksForDay(deliveryPicks({ items: own, swaps: [], addons: [], orderPlanId: size.planId, categoriesByKey: new Map() } as never) as never, weekendCategories, false);
    out.set(size.id, { publicId: size.id, food: tiffinFoodCost(picks, rates, null).cost });
  }
  return out;
}

/** Plan cost (food + driver + other per tiffin × tiffins) for each order on a listing page. Null = no cost known. */
export async function planCostsForOrders(db: Db, orderPublicIds: string[]): Promise<Record<string, number | null>> {
  if (orderPublicIds.length === 0) return {};
  const rows = await db
    .select({ publicId: s.orders.id, mealSizeId: s.orders.mealSizeId, tiffinCount: s.orders.tiffinCount })
    .from(s.orders)
    .where(sql`${s.orders.id} in (select value from json_each(${JSON.stringify(orderPublicIds)}))`);
  const [food, a] = await Promise.all([foodPerTiffinByMealSize(db, [...new Set(rows.map((r) => r.mealSizeId))]), getProfitabilityAssumptions(db)]);
  return Object.fromEntries(
    rows.map((r) => {
      const f = food.get(r.mealSizeId)?.food;
      return [r.publicId, f == null ? null : (orderCosting(f, r.tiffinCount, a)?.cost ?? null)];
    }),
  );
}

/** Plan cost, the below-cost floor and the target-margin price for a quote. Null when no cost is known. */
export async function loadOrderCostingD1(db: Db, mealSizePublicId: string, tiffinCount: number) {
  const [foods, a] = await Promise.all([foodPerTiffinByMealSize(db, [mealSizePublicId]), getProfitabilityAssumptions(db)]);
  const food = [...foods.values()][0]?.food ?? null;
  return food == null ? null : orderCosting(food, tiffinCount, a);
}

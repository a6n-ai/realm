import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { categoryCostRates, dishCategories, mealSizeItems, mealSizes, orders } from "@/db/schema";
import { picksForDay, tiffinFoodCost, type CostRate } from "@/lib/analytics/food-cost";
import { deliveryPicks } from "@/lib/analytics/food-cost.service";
import { getProfitabilityAssumptions } from "@/lib/analytics/profitability-settings";

export { orderCosting, type OrderCosting } from "./meal-cost.pure";
import { orderCosting, type OrderCosting } from "./meal-cost.pure";

/** Food cost of one tiffin per meal size: its composition at the category cost rates, or its cost price override. Null = unknown. */
export async function foodPerTiffinByMealSize(where: { ids?: bigint[]; publicIds?: string[] }): Promise<Map<bigint, { publicId: string; food: number | null }>> {
  const out = new Map<bigint, { publicId: string; food: number | null }>();
  const filter = where.ids ? inArray(mealSizes.id, where.ids) : inArray(mealSizes.publicId, where.publicIds ?? []);
  if ((where.ids ?? where.publicIds ?? []).length === 0) return out;
  const sizes = await db.select({ id: mealSizes.id, publicId: mealSizes.publicId, planId: mealSizes.planId, costPrice: mealSizes.costPrice }).from(mealSizes).where(filter);
  if (sizes.length === 0) return out;
  const [items, rateRows, weekendRows] = await Promise.all([
    db
      .select({ mealSizeId: mealSizeItems.mealSizeId, category: mealSizeItems.category, planId: mealSizeItems.planId, tuAmount: mealSizeItems.tuAmount, sortOrder: mealSizeItems.sortOrder })
      .from(mealSizeItems)
      .where(inArray(mealSizeItems.mealSizeId, sizes.map((m) => m.id))),
    db
      .select({ category: categoryCostRates.category, planId: categoryCostRates.planId, organizationId: categoryCostRates.organizationId, tu: categoryCostRates.tu, costBase: categoryCostRates.costBase, costPerTu: categoryCostRates.costPerTu })
      .from(categoryCostRates)
      .where(eq(categoryCostRates.active, true)),
    db.select({ key: dishCategories.key }).from(dishCategories).where(eq(dishCategories.weekend, true)),
  ]);
  const weekendCategories = new Set(weekendRows.map((r) => r.key));
  const rates: CostRate[] = rateRows.map((r) => ({ ...r, tu: r.tu == null ? null : Number(r.tu), costBase: Number(r.costBase), costPerTu: Number(r.costPerTu) }));
  for (const size of sizes) {
    if (size.costPrice != null) {
      out.set(size.id, { publicId: size.publicId, food: Number(size.costPrice) });
      continue;
    }
    const own = items.filter((i) => i.mealSizeId === size.id);
    if (own.length === 0 || rates.length === 0) {
      out.set(size.id, { publicId: size.publicId, food: null });
      continue;
    }
    // shortcut: global rates and no add-ons; quotes happen before an org or add-on cost is known, upgrade if clients get own rates.
    // shortcut: a quote prices every tiffin as a weekday one; upgrade if weekend tiffins are priced apart.
    const picks = picksForDay(deliveryPicks({ items: own, swaps: [], addons: [], orderPlanId: size.planId, categoriesByKey: new Map() }), weekendCategories, false);
    out.set(size.id, { publicId: size.publicId, food: tiffinFoodCost(picks, rates, null).cost });
  }
  return out;
}

async function foodPerTiffin(mealSizePublicId: string): Promise<number | null> {
  const [hit] = (await foodPerTiffinByMealSize({ publicIds: [mealSizePublicId] })).values();
  return hit?.food ?? null;
}

/** Plan cost, the below-cost floor and the target-margin price for a quote. Null when no cost is known. */
export async function loadOrderCosting(mealSizePublicId: string, tiffinCount: number): Promise<OrderCosting | null> {
  const [food, a] = await Promise.all([foodPerTiffin(mealSizePublicId), getProfitabilityAssumptions()]);
  return food == null ? null : orderCosting(food, tiffinCount, a);
}

/** Plan cost (food + driver + other per tiffin × tiffins) for each order on a listing page. Null = no cost known. */
export async function planCostsForOrders(orderPublicIds: string[]): Promise<Record<string, number | null>> {
  if (orderPublicIds.length === 0) return {};
  const rows = await db
    .select({ publicId: orders.publicId, mealSizeId: orders.mealSizeId, tiffinCount: orders.tiffinCount })
    .from(orders)
    .where(inArray(orders.publicId, orderPublicIds));
  const [food, a] = await Promise.all([foodPerTiffinByMealSize({ ids: [...new Set(rows.map((r) => r.mealSizeId))] }), getProfitabilityAssumptions()]);
  return Object.fromEntries(
    rows.map((r) => {
      const f = food.get(r.mealSizeId)?.food;
      return [r.publicId, f == null ? null : (orderCosting(f, r.tiffinCount, a)?.cost ?? null)];
    }),
  );
}

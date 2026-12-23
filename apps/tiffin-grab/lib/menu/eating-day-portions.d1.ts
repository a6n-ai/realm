import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { forPlan } from "./dish-categories.d1";
import { buildPortionsAfterSwaps, type EatingDayForPortions, type PortionsByDate } from "./eating-day-portions.pure";
import { loadMealSizeItems } from "./meal-size-items.d1";
import { addonItemsForOrder, type AddonItemRow } from "./order-addon-items.d1";

export { addonItemsForOrder, type AddonItemRow, type PortionsByDate };

/**
 * Portions per category for each eating day that has swaps, after them (2 roti → 1 rice makes
 * Rice "2 unit"). Info views show these totals instead of listing the swaps, which are only how
 * a choice is stored. Days without swaps are left out: the plan's base portions apply.
 */
export async function portionsAfterSwaps(
  db: Db,
  orderPublicId: string,
  days: { eatingDays?: EatingDayForPortions[] }[],
): Promise<PortionsByDate> {
  const swapped = days.flatMap((d) => d.eatingDays ?? []).filter((e) => e.appliedSwaps.length > 0);
  if (swapped.length === 0) return {};
  const [order] = await db.select({ id: s.orders.id, mealSizeId: s.orders.mealSizeId, planId: s.orders.planId })
    .from(s.orders).where(eq(s.orders.id, orderPublicId)).limit(1);
  if (!order) return {};
  const [sizeItems, addonItems, planCats] = await Promise.all([
    loadMealSizeItems(db, order.mealSizeId),
    addonItemsForOrder(db, order.id),
    forPlan(db, order.planId),
  ]);
  return buildPortionsAfterSwaps(swapped, sizeItems, addonItems, planCats);
}

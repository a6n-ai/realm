import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { forPlan } from "./dish-categories.d1";
import { buildPortionsAfterSwaps, type EatingDayForPortions, type PortionsByDate } from "./eating-day-portions.pure";
import { ADDON_SORT_BASE } from "./grid-types";
import { loadMealSizeItems } from "./meal-size-items.d1";

export type { PortionsByDate };

export type AddonItemRow = {
  category: string;
  tuAmount: string;
  sortOrder: number;
  planId: string;
  fallbackPlanIds: string[];
  maxTuAmount: null;
  addon: true;
};

/** Add-on rows for one order, expanded by qty after meal_size_items sortOrders. Shared with resolve-delivery-meal.d1. */
export async function addonItemsForOrder(db: Db, orderId: string): Promise<AddonItemRow[]> {
  const rows = await db
    .select({
      category: s.orderAddons.category,
      tuAmount: s.orderAddons.tuAmount,
      qty: s.orderAddons.qty,
      planId: s.orderAddons.planId,
      fallbackPlanIds: s.orderAddons.fallbackPlanIds,
    })
    .from(s.orderAddons)
    .where(and(eq(s.orderAddons.orderId, orderId), isNotNull(s.orderAddons.planId)))
    .orderBy(asc(s.orderAddons.createdAt), sql`${s.orderAddons}.rowid`);
  const list: AddonItemRow[] = [];
  for (const r of rows) {
    for (let i = 0; i < r.qty; i++) {
      list.push({
        category: r.category,
        tuAmount: r.tuAmount,
        sortOrder: ADDON_SORT_BASE + list.length,
        planId: r.planId,
        fallbackPlanIds: r.fallbackPlanIds,
        maxTuAmount: null,
        addon: true,
      });
    }
  }
  return list;
}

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

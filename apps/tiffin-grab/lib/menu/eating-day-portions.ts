import { loadMealSizeItems } from "@/lib/menu/meal-size-items";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { orders } from "@/db/schema";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import type { CalendarDay } from "@/lib/deliveries/customer-deliveries.service";
import { buildPortionsAfterSwaps, type PortionsByDate } from "./eating-day-portions.pure";
import { addonItemsForOrder } from "./order-addon-items";

export type { PortionsByDate };

/**
 * Portions per category for each eating day that has swaps, after them (2 roti → 1 rice makes
 * Rice "2 unit"). Info views show these totals instead of listing the swaps, which are only how
 * a choice is stored. Days without swaps are left out: the plan's base portions apply.
 */
export async function portionsAfterSwaps(orderPublicId: string, days: CalendarDay[]): Promise<PortionsByDate> {
  const swapped = days.flatMap((d) => d.eatingDays ?? []).filter((e) => e.appliedSwaps.length > 0);
  if (swapped.length === 0) return {};
  const [order] = await db.select({ id: orders.id, mealSizeId: orders.mealSizeId, planId: orders.planId })
    .from(orders).where(eq(orders.publicId, orderPublicId)).limit(1);
  if (!order) return {};
  const [sizeItems, addonItems, planCats] = await Promise.all([
    loadMealSizeItems(order.mealSizeId),
    addonItemsForOrder(order.id),
    dishCategoriesService.forPlan(order.planId),
  ]);
  return buildPortionsAfterSwaps(swapped, sizeItems, addonItems, planCats);
}

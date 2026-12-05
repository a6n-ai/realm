import { cache } from "react";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { categoryCostRates, deliveries, deliveryCategorySwaps, dishCategories, dishes, mealSizeItems, orderAddons, orders } from "@/db/schema";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { type TuCategory } from "@/lib/menu/format-tu";
import { ADDON_SORT_BASE } from "@/lib/menu/grid-types";
import { slotRowsAfterSwaps, type MealSizeItemRow, type PortionSwap } from "@/lib/menu/pick-size";
import { swapsForDay } from "@/lib/menu/trip-meals";
import { readMealCounts, type DeliveryMeals } from "@/lib/menu/meal-picks.service";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import { isWeekendIso, picksForDay, tiffinFoodCost, type CostPick, type CostRate } from "./food-cost";
import { deliveredWhere } from "./delivered-where";
import { noOrgs } from "./metrics/scope";

/** `freeFood`/`freeTiffins`: the part of the day that went out as free (complimentary) tiffins. */
export type FoodCostDay = { foodCost: number; tiffinsWithoutRate: number; unratedCategories: string[]; freeFood: number; freeTiffins: number };

/** One tiffin's picks for one eating day: the meal's rows plus add-on rows, folded through that day's swaps like the kitchen sheet. */
export function deliveryPicks(input: {
  items: (MealSizeItemRow & { planId: bigint })[];
  swaps: PortionSwap[];
  addons: { category: string; planId: bigint; tuAmount: number; qty: number }[];
  orderPlanId: bigint;
  categoriesByKey: Map<string, TuCategory>;
}): CostPick[] {
  const { items, swaps, addons, orderPlanId, categoriesByKey } = input;
  const mealPlans = new Map<string, bigint[]>();
  for (const item of items.toSorted((a, b) => a.sortOrder - b.sortOrder)) {
    const list = mealPlans.get(item.category) ?? [];
    list.push(item.planId);
    mealPlans.set(item.category, list);
  }

  const addonRows = addons.flatMap((a) => Array.from({ length: a.qty }, () => a));
  const rows = [...items, ...addonRows.map((a, i) => ({ category: a.category, planId: a.planId, tuAmount: a.tuAmount, sortOrder: ADDON_SORT_BASE + i }))].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
  const rowPlans = new Map<string, bigint[]>();
  for (const row of rows) {
    const list = rowPlans.get(row.category) ?? [];
    list.push(row.planId);
    rowPlans.set(row.category, list);
  }

  const picks: CostPick[] = [];
  for (const [category, slots] of slotRowsAfterSwaps(rows, swaps, categoriesByKey)) {
    for (const slot of slots) {
      // A received slot has no source row: it is priced on the meal's first item of its category, else the order's plan.
      const planId = slot.row == null ? (mealPlans.get(category)?.[0] ?? orderPlanId) : rowPlans.get(category)![slot.row]!;
      picks.push({ category, planId, tu: slot.value });
    }
  }
  return picks;
}

/**
 * Internal food cost per delivery date (Analytics → Profitability). A trip's eating days all
 * land on its delivery date, the same date the revenue query groups by.
 */
export async function foodCostByDate(scope: AnalyticsScope, from: string, to: string): Promise<Map<string, FoodCostDay>> {
  const out = new Map<string, FoodCostDay>();
  for (const t of await foodCostByTrip(scope, from, to)) {
    const day = out.get(t.deliveryDate) ?? { foodCost: 0, tiffinsWithoutRate: 0, unratedCategories: [], freeFood: 0, freeTiffins: 0 };
    day.foodCost += t.foodCost;
    day.tiffinsWithoutRate += t.tiffinsWithoutRate;
    day.freeFood += t.freeFood;
    day.freeTiffins += t.freeTiffins;
    day.unratedCategories = [...new Set([...day.unratedCategories, ...t.unratedCategories])].sort();
    out.set(t.deliveryDate, day);
  }
  return out;
}

export type FoodCostTrip = FoodCostDay & { deliveryId: bigint; orderId: bigint; deliveryDate: string };

/** Dish counts of the meal deliveries, read in slices: one id is one bind parameter and Postgres caps a query at 65535. */
async function loadMeals(deliveryIds: bigint[]) {
  const meals = new Map<bigint, DeliveryMeals>();
  for (let i = 0; i < deliveryIds.length; i += 5000) {
    for (const [id, read] of await readMealCounts(deliveryIds.slice(i, i + 5000))) meals.set(id, read);
  }
  const ids = [...new Set([...meals.values()].flatMap((r) => r.meals.map((m) => m.dishId)))];
  const rows = ids.length ? await db.select({ id: dishes.id, planId: dishes.planId, category: dishes.category }).from(dishes).where(inArray(dishes.id, ids)) : [];
  return { meals, dishById: new Map(rows.map((d) => [d.id, d])) };
}

/**
 * Food cost of each delivered trip in the window (every eating day it carries). Cached per request,
 * so Profitability's report and its Orders by week table share one pass over the same range.
 */
export const foodCostByTrip = cache(loadFoodCostByTrip);

async function loadFoodCostByTrip(scope: AnalyticsScope, from: string, to: string): Promise<FoodCostTrip[]> {
  const out: FoodCostTrip[] = [];
  if (noOrgs(scope)) return out;

  const trips = await db
    .select({
      id: deliveries.id,
      deliveryDate: deliveries.deliveryDate,
      coversDates: deliveries.coversDates,
      tiffinUnits: deliveries.tiffinUnits,
      free: sql<boolean>`${deliveries.complimentaryNote} is not null`,
      orderId: orders.id,
      mealSizeId: orders.mealSizeId,
      planId: orders.planId,
      organizationId: orders.organizationId,
      ordering: orders.ordering,
    })
    .from(deliveries)
    .innerJoin(orders, eq(deliveries.orderId, orders.id))
    .where(deliveredWhere(scope, from, to));
  if (trips.length === 0) return out;

  // Subqueries, not id lists: a 12-month range can exceed Postgres's 65535 bind-parameter limit.
  const deliveredIds = db.select({ id: deliveries.id }).from(deliveries).innerJoin(orders, eq(deliveries.orderId, orders.id)).where(deliveredWhere(scope, from, to));
  const deliveredOrderIds = db.select({ id: orders.id }).from(deliveries).innerJoin(orders, eq(deliveries.orderId, orders.id)).where(deliveredWhere(scope, from, to));
  const mealSizeIds = [...new Set(trips.map((t) => t.mealSizeId))];
  const [items, swapRows, addonRows, categoryRows, rateRows] = await Promise.all([
    db
      .select({ mealSizeId: mealSizeItems.mealSizeId, category: mealSizeItems.category, planId: mealSizeItems.planId, tuAmount: mealSizeItems.tuAmount, sortOrder: mealSizeItems.sortOrder })
      .from(mealSizeItems)
      .where(inArray(mealSizeItems.mealSizeId, mealSizeIds)),
    db
      .select({
        deliveryId: deliveryCategorySwaps.deliveryId,
        forDate: deliveryCategorySwaps.forDate,
        fromCategory: deliveryCategorySwaps.fromCategory,
        toCategory: deliveryCategorySwaps.toCategory,
        qtyFrom: deliveryCategorySwaps.qtyFrom,
        qtyTo: deliveryCategorySwaps.qtyTo,
        fromRow: deliveryCategorySwaps.fromRow,
        receiveTu: deliveryCategorySwaps.receiveTu,
      })
      .from(deliveryCategorySwaps)
      .where(inArray(deliveryCategorySwaps.deliveryId, deliveredIds))
      .orderBy(asc(deliveryCategorySwaps.id)),
    db
      .select({ orderId: orderAddons.orderId, category: orderAddons.category, planId: orderAddons.planId, tuAmount: orderAddons.tuAmount, qty: orderAddons.qty })
      .from(orderAddons)
      .where(inArray(orderAddons.orderId, deliveredOrderIds))
      .orderBy(asc(orderAddons.id)),
    db
      .select({ key: dishCategories.key, tuUnitType: dishCategories.tuUnitType, tuUnitSize: dishCategories.tuUnitSize, tuUnitLabel: dishCategories.tuUnitLabel, selectable: dishCategories.selectable, weekend: dishCategories.weekend })
      .from(dishCategories),
    db
      .select({ category: categoryCostRates.category, planId: categoryCostRates.planId, organizationId: categoryCostRates.organizationId, tu: categoryCostRates.tu, costBase: categoryCostRates.costBase, costPerTu: categoryCostRates.costPerTu })
      .from(categoryCostRates)
      .where(eq(categoryCostRates.active, true)),
  ]);

  const itemsByMeal = new Map<bigint, (MealSizeItemRow & { planId: bigint })[]>();
  for (const i of items) {
    const list = itemsByMeal.get(i.mealSizeId) ?? [];
    list.push({ category: i.category, planId: i.planId, tuAmount: i.tuAmount, sortOrder: i.sortOrder });
    itemsByMeal.set(i.mealSizeId, list);
  }
  const swapsByDelivery = new Map<bigint, typeof swapRows>();
  for (const s of swapRows) {
    const list = swapsByDelivery.get(s.deliveryId) ?? [];
    list.push(s);
    swapsByDelivery.set(s.deliveryId, list);
  }
  const addonsByOrder = new Map<bigint, { category: string; planId: bigint; tuAmount: number; qty: number }[]>();
  for (const a of addonRows) {
    const list = addonsByOrder.get(a.orderId) ?? [];
    list.push({ category: a.category, planId: a.planId, tuAmount: Number(a.tuAmount), qty: a.qty });
    addonsByOrder.set(a.orderId, list);
  }
  const categoriesByKey = new Map<string, TuCategory>(
    categoryRows.map((c) => [c.key, { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable }]),
  );
  const weekendCategories = new Set(categoryRows.filter((c) => c.weekend).map((c) => c.key));
  const rates: CostRate[] = rateRows.map((r) => ({
    category: r.category,
    planId: r.planId,
    organizationId: r.organizationId,
    tu: r.tu == null ? null : Number(r.tu),
    costBase: Number(r.costBase),
    costPerTu: Number(r.costPerTu),
  }));

  const { meals, dishById } = await loadMeals(trips.filter(isQuantityOrder).map((t) => t.id));

  for (const trip of trips) {
    const byMeal = isQuantityOrder(trip);
    // A meal delivery is priced meal by meal, so it has no eating days to walk.
    const days = byMeal ? [] : coveredDates({ deliveryDate: trip.deliveryDate, coversDates: trip.coversDates });
    const persons = trip.tiffinUnits / days.length;
    const cost: FoodCostTrip = { deliveryId: trip.id, orderId: trip.orderId, deliveryDate: trip.deliveryDate, foodCost: 0, tiffinsWithoutRate: 0, unratedCategories: [], freeFood: 0, freeTiffins: 0 };
    const unrated = new Set<string>();
    const mealItems = itemsByMeal.get(trip.mealSizeId) ?? [];
    if (byMeal) {
      const read = meals.get(trip.id)!;
      let counted = 0;
      for (const m of read.state === "no-menu" ? [] : read.meals) {
        const dish = dishById.get(m.dishId)!;
        // A meal is the size's row of its dish's plan.
        const item = mealItems.find((i) => i.planId === dish.planId);
        const priced = item ? tiffinFoodCost([{ category: item.category, planId: dish.planId, tu: Number(item.tuAmount) }], rates, trip.organizationId) : { cost: 0, unrated: [dish.category ?? ""] };
        const n = m.chosen + m.auto;
        counted += n;
        cost.foodCost += priced.cost * n;
        if (priced.unrated.length > 0) {
          cost.tiffinsWithoutRate += n;
          priced.unrated.forEach((c) => unrated.add(c));
        }
      }
      // Meals with no dish counted against them (no menu, never filled) are unrated, not free.
      cost.tiffinsWithoutRate += Math.max(0, trip.tiffinUnits - counted);
    }
    for (const eatingDay of days) {
      const picks = picksForDay(deliveryPicks({
        items: mealItems,
        swaps: swapsForDay(swapsByDelivery.get(trip.id) ?? [], { id: trip.id, deliveryDate: trip.deliveryDate }, eatingDay),
        addons: addonsByOrder.get(trip.orderId) ?? [],
        orderPlanId: trip.planId,
        categoriesByKey,
      }), weekendCategories, isWeekendIso(eatingDay));
      const priced = tiffinFoodCost(picks, rates, trip.organizationId);
      cost.foodCost += priced.cost * persons;
      // A meal size with no items has no composition to price, so it is unrated rather than free.
      if (mealItems.length === 0 || priced.unrated.length > 0) {
        cost.tiffinsWithoutRate += persons;
        priced.unrated.forEach((c) => unrated.add(c));
      }
    }
    cost.unratedCategories = [...unrated].sort();
    if (trip.free) {
      cost.freeFood = cost.foodCost;
      cost.freeTiffins = trip.tiffinUnits;
    }
    out.push(cost);
  }
  return out;
}

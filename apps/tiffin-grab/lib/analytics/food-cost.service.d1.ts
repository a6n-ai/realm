import { asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { chunks } from "@/lib/menu/batch.d1";
import type { TuCategory } from "@/lib/menu/format-tu";
import { readMealCounts, type DeliveryMeals } from "@/lib/menu/meal-picks.service.d1";
import type { MealSizeItemRow } from "@/lib/menu/pick-size";
import { swapsForDay } from "@/lib/menu/trip-meals.pure";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { deliveredWhere } from "./delivered-where.d1";
import { isWeekendIso, picksForDay, tiffinFoodCost, type CostPick, type CostRate } from "./food-cost";
import { deliveryPicks, type FoodCostDay } from "./food-cost.service.pure";
import { noOrgs } from "./metrics/scope.d1";

export { deliveryPicks, type FoodCostDay };
export type FoodCostTrip = FoodCostDay & { deliveryId: string; orderId: string; deliveryDate: string };

/**
 * Internal food cost per delivery date (Analytics -> Profitability). A trip's eating days all
 * land on its delivery date, the same date the revenue query groups by.
 */
export async function foodCostByDate(
  db: Db,
  scope: AnalyticsScope,
  from: string,
  to: string,
  now = Date.now(),
): Promise<Map<string, FoodCostDay>> {
  const out = new Map<string, FoodCostDay>();
  for (const t of await foodCostByTrip(db, scope, from, to, now)) {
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

async function loadMeals(db: Db, scope: AnalyticsScope, deliveryIds: string[], now: number) {
  if (deliveryIds.length === 0) {
    return {
      meals: new Map<string, DeliveryMeals>(),
      dishById: new Map<string, { id: string; planId: string; category: string | null }>(),
    };
  }
  const meals = await readMealCounts(
    db,
    d1CalendarDeps(db),
    { kind: "staff", userId: "", visible: scope.orgIds, canWrite: false },
    deliveryIds,
    now,
  );
  const ids = [...new Set([...meals.values()].flatMap((r) => r.meals.map((m) => m.dishId)))];
  const rows: { id: string; planId: string; category: string | null }[] = [];
  for (const part of chunks(ids)) {
    rows.push(
      ...(await db
        .select({ id: s.dishes.id, planId: s.dishes.planId, category: s.dishes.category })
        .from(s.dishes)
        .where(inArray(s.dishes.id, part))),
    );
  }
  return { meals, dishById: new Map(rows.map((d) => [d.id, d])) };
}

export async function foodCostByTrip(
  db: Db,
  scope: AnalyticsScope,
  from: string,
  to: string,
  now = Date.now(),
): Promise<FoodCostTrip[]> {
  const out: FoodCostTrip[] = [];
  if (noOrgs(scope)) return out;

  const trips = await db
    .select({
      id: s.deliveries.id,
      deliveryDate: s.deliveries.deliveryDate,
      coversDates: s.deliveries.coversDates,
      tiffinUnits: s.deliveries.tiffinUnits,
      free: sql<number>`(${s.deliveries.complimentaryNote} is not null)`,
      orderId: s.orders.id,
      mealSizeId: s.orders.mealSizeId,
      planId: s.orders.planId,
      organizationId: s.orders.organizationId,
      ordering: s.orders.ordering,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(deliveredWhere(scope, from, to));
  if (trips.length === 0) return out;

  const deliveredIds = db
    .select({ id: s.deliveries.id })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(deliveredWhere(scope, from, to));
  const deliveredOrderIds = db
    .select({ id: s.orders.id })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(deliveredWhere(scope, from, to));
  const mealSizeIds = [...new Set(trips.map((t) => t.mealSizeId))];

  const [itemRows, swapRows, addonRows, categoryRows, rateRows] = await Promise.all([
    (async () => {
      const rows: { mealSizeId: string | null; category: string; planId: string; tuAmount: string; sortOrder: number }[] = [];
      for (const part of chunks(mealSizeIds)) {
        rows.push(
          ...(await db
            .select({
              mealSizeId: s.mealSizeItems.mealSizeId,
              category: s.mealSizeItems.category,
              planId: s.mealSizeItems.planId,
              tuAmount: s.mealSizeItems.tuAmount,
              sortOrder: s.mealSizeItems.sortOrder,
            })
            .from(s.mealSizeItems)
            .where(inArray(s.mealSizeItems.mealSizeId, part))),
        );
      }
      return rows;
    })(),
    db
      .select({
        deliveryId: s.deliveryCategorySwaps.deliveryId,
        forDate: s.deliveryCategorySwaps.forDate,
        fromCategory: s.deliveryCategorySwaps.fromCategory,
        toCategory: s.deliveryCategorySwaps.toCategory,
        qtyFrom: s.deliveryCategorySwaps.qtyFrom,
        qtyTo: s.deliveryCategorySwaps.qtyTo,
        fromRow: s.deliveryCategorySwaps.fromRow,
        receiveTu: s.deliveryCategorySwaps.receiveTu,
      })
      .from(s.deliveryCategorySwaps)
      .where(inArray(s.deliveryCategorySwaps.deliveryId, deliveredIds))
      .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`),
    db
      .select({
        orderId: s.orderAddons.orderId,
        category: s.orderAddons.category,
        planId: s.orderAddons.planId,
        tuAmount: s.orderAddons.tuAmount,
        qty: s.orderAddons.qty,
      })
      .from(s.orderAddons)
      .where(inArray(s.orderAddons.orderId, deliveredOrderIds))
      .orderBy(asc(s.orderAddons.createdAt), sql`${s.orderAddons}.rowid`),
    db
      .select({
        key: s.dishCategories.key,
        tuUnitType: s.dishCategories.tuUnitType,
        tuUnitSize: s.dishCategories.tuUnitSize,
        tuUnitLabel: s.dishCategories.tuUnitLabel,
        selectable: s.dishCategories.selectable,
        weekend: s.dishCategories.weekend,
      })
      .from(s.dishCategories),
    db
      .select({
        category: s.categoryCostRates.category,
        planId: s.categoryCostRates.planId,
        organizationId: s.categoryCostRates.organizationId,
        tu: s.categoryCostRates.tu,
        costBase: s.categoryCostRates.costBase,
        costPerTu: s.categoryCostRates.costPerTu,
      })
      .from(s.categoryCostRates)
      .where(eq(s.categoryCostRates.active, true)),
  ]);

  const itemsByMeal = new Map<string, (MealSizeItemRow & { planId: string })[]>();
  for (const i of itemRows) {
    if (!i.mealSizeId) continue;
    const list = itemsByMeal.get(i.mealSizeId) ?? [];
    list.push({ category: i.category, planId: i.planId, tuAmount: i.tuAmount, sortOrder: i.sortOrder });
    itemsByMeal.set(i.mealSizeId, list);
  }
  const swapsByDelivery = new Map<string, typeof swapRows>();
  for (const sw of swapRows) {
    if (!sw.deliveryId) continue;
    const list = swapsByDelivery.get(sw.deliveryId) ?? [];
    list.push(sw);
    swapsByDelivery.set(sw.deliveryId, list);
  }
  const addonsByOrder = new Map<string, { category: string; planId: string; tuAmount: number; qty: number }[]>();
  for (const a of addonRows) {
    const list = addonsByOrder.get(a.orderId) ?? [];
    list.push({ category: a.category, planId: a.planId, tuAmount: Number(a.tuAmount), qty: a.qty });
    addonsByOrder.set(a.orderId, list);
  }
  const categoriesByKey = new Map<string, TuCategory>(
    categoryRows.map((c) => [
      c.key,
      { tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel, selectable: c.selectable },
    ]),
  );
  const weekendCategories = new Set(categoryRows.filter((c) => c.weekend).map((c) => c.key));
  const rates = rateRows.map((r) => ({
    category: r.category,
    planId: r.planId,
    organizationId: r.organizationId,
    tu: r.tu == null ? null : Number(r.tu),
    costBase: Number(r.costBase),
    costPerTu: Number(r.costPerTu),
  })) as unknown as CostRate[];

  const { meals, dishById } = await loadMeals(
    db,
    scope,
    trips.filter(isQuantityOrder).map((t) => t.id),
    now,
  );

  for (const trip of trips) {
    const byMeal = isQuantityOrder(trip);
    const days = byMeal ? [] : coveredDates({ deliveryDate: trip.deliveryDate, coversDates: trip.coversDates });
    const persons = days.length > 0 ? trip.tiffinUnits / days.length : 0;
    const cost: FoodCostTrip = {
      deliveryId: trip.id,
      orderId: trip.orderId,
      deliveryDate: trip.deliveryDate,
      foodCost: 0,
      tiffinsWithoutRate: 0,
      unratedCategories: [],
      freeFood: 0,
      freeTiffins: 0,
    };
    const unrated = new Set<string>();
    const mealItems = itemsByMeal.get(trip.mealSizeId) ?? [];
    if (byMeal) {
      const read = meals.get(trip.id);
      let counted = 0;
      for (const m of !read || read.state === "no-menu" ? [] : read.meals) {
        const dish = dishById.get(m.dishId);
        if (!dish) continue;
        const item = mealItems.find((i) => i.planId === dish.planId);
        const priced = item
          ? tiffinFoodCost(
              [{ category: item.category, planId: dish.planId, tu: Number(item.tuAmount) }] as unknown as CostPick[],
              rates,
              trip.organizationId,
            )
          : { cost: 0, unrated: [dish.category ?? ""] };
        const n = m.chosen + m.auto;
        counted += n;
        cost.foodCost += priced.cost * n;
        if (priced.unrated.length > 0) {
          cost.tiffinsWithoutRate += n;
          priced.unrated.forEach((c) => unrated.add(c));
        }
      }
      cost.tiffinsWithoutRate += Math.max(0, trip.tiffinUnits - counted);
    }
    for (const eatingDay of days) {
      const rawPicks = deliveryPicks({
        items: mealItems,
        swaps: swapsForDay(swapsByDelivery.get(trip.id) ?? [], { id: trip.id, deliveryDate: trip.deliveryDate }, eatingDay),
        addons: addonsByOrder.get(trip.orderId) ?? [],
        orderPlanId: trip.planId,
        categoriesByKey,
      }) as unknown as CostPick[];
      const picks = picksForDay(rawPicks, weekendCategories, isWeekendIso(eatingDay));
      const priced = tiffinFoodCost(picks, rates, trip.organizationId);
      cost.foodCost += priced.cost * persons;
      if (mealItems.length === 0 || priced.unrated.length > 0) {
        cost.tiffinsWithoutRate += persons;
        priced.unrated.forEach((c) => unrated.add(c));
      }
    }
    cost.unratedCategories = [...unrated].sort();
    if (Boolean(trip.free)) {
      cost.freeFood = cost.foodCost;
      cost.freeTiffins = trip.tiffinUnits;
    }
    out.push(cost);
  }
  return out;
}

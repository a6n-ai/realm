// Single source of truth for "what a subscriber receives" for a given order/week/day/person:
// buildMealsGrid must show exactly what this resolves, so any fulfillment/kitchen read
// reuses this instead of re-deriving the pick -> isDefault fallback.
import { requestMemo } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { coveredDates, swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { chunks } from "@/lib/menu/batch.d1";
import { forPlan } from "@/lib/menu/dish-categories.d1";
import { allowedDishIdsForMealSize, exclusiveDishIdsForPlan } from "@/lib/menu/dish-eligibility.d1";
import { addonItemsForOrder, type AddonItemRow } from "@/lib/menu/eating-day-portions.d1";
import { listEnabledForOrder } from "@/lib/menu/meal-rules.d1";
import { loadMealSizeItems } from "@/lib/menu/meal-size-items.d1";
import {
  buildPickContext,
  resolveCategoriesForDay,
  resolvedMealsWeekKey,
  rowPlansAfterSwapsFor,
  sideResolver,
  validateSwapStack,
  type MealItem,
  type MealPick,
  type PureRowPlans,
  type ResolvedCategory as PureResolvedCategory,
  type ResolvedMealsWeek as PureResolvedMealsWeek,
} from "@/lib/menu/resolve-delivery-meal.pure";
import { loadSideRules, rolesAfterSwaps, sideRulesForDay } from "@/lib/menu/side-rules.d1";
import { applySwapsToCounts, type SwapRow } from "@/lib/menu/swap-rules";
import { dateInWeek } from "@/lib/menu/week";

type Order = Pick<typeof s.orders.$inferSelect, "id" | "planId" | "mealSizeId" | "categoryCounts">;
type Week = Pick<typeof s.menuWeeks.$inferSelect, "id" | "weekStart">;

type Item = MealItem<string>;
type Pick_ = MealPick<string>;

export type ResolvedCategory = PureResolvedCategory<string>;
export type ResolvedMealsWeek = PureResolvedMealsWeek<string>;
export type RowPlansD1 = PureRowPlans<string>;

export {
  applySwapsToCounts,
  resolveCategoriesForDay,
  resolvedMealsWeekKey,
  validateSwapStack,
  type SwapRow,
};

function loadSizeContext(db: Db, order: Order) {
  const byPlan = new Map<string, Promise<Set<string>>>();
  const dishIds = (planId: string) => {
    if (!byPlan.has(planId)) byPlan.set(planId, exclusiveDishIdsForPlan(db, planId));
    return byPlan.get(planId)!;
  };
  const size = db.select({ custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, order.mealSizeId)).limit(1);
  return Promise.all([
    allowedDishIdsForMealSize(db, order.mealSizeId, dishIds),
    dishIds(order.planId),
    loadMealSizeItems(db, order.mealSizeId),
    size.then(([row]) => listEnabledForOrder(db, { planId: order.planId, mealSizeId: order.mealSizeId, custom: row?.custom ?? false })),
    size,
  ]);
}

function loadDayItems(db: Db, weekId: string, dayOfWeek: DayOfWeek): Promise<Item[]> {
  return db
    .select({ slot: s.dishCategories.key, dishId: s.menuItems.dishId, isDefault: s.menuItems.isDefault, name: s.dishes.name, publicId: s.dishes.id, planId: s.dishes.planId })
    .from(s.menuItems)
    .innerJoin(s.dishes, eq(s.menuItems.dishId, s.dishes.id))
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(and(eq(s.menuItems.menuWeekId, weekId), eq(s.menuItems.dayOfWeek, dayOfWeek)))
    .orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt), sql`${s.menuItems}.rowid`);
}

function loadWeekItems(db: Db, weekId: string) {
  return db
    .select({ dayOfWeek: s.menuItems.dayOfWeek, slot: s.dishCategories.key, dishId: s.menuItems.dishId, isDefault: s.menuItems.isDefault, name: s.dishes.name, publicId: s.dishes.id, planId: s.dishes.planId, image: s.dishes.image })
    .from(s.menuItems)
    .innerJoin(s.dishes, eq(s.menuItems.dishId, s.dishes.id))
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(eq(s.menuItems.menuWeekId, weekId))
    .orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt), sql`${s.menuItems}.rowid`);
}

async function carryingTrips(db: Db, orderId: string, from: string, until: string) {
  const rows = await db
    .select({ id: s.deliveries.id, deliveryDate: s.deliveries.deliveryDate, coversDates: s.deliveries.coversDates })
    .from(s.deliveries)
    .where(and(
      eq(s.deliveries.orderId, orderId),
      eq(s.deliveries.status, "scheduled"),
      isNull(s.deliveries.mergedIntoDeliveryId),
      gte(s.deliveries.deliveryDate, addDaysIso(from, -7)),
      lte(s.deliveries.deliveryDate, addDaysIso(until, 7)),
    ))
    .orderBy(asc(s.deliveries.deliveryDate));
  const out = new Map<string, (typeof rows)[number]>();
  for (const trip of rows) {
    for (const date of coveredDates(trip)) {
      if (date >= from && date <= until && !out.has(date)) out.set(date, trip);
    }
  }
  return out;
}

/**
 * Request-scoped lookups for callers resolving a whole day of tiffins: all but picks and add-ons is shared
 * per plan and meal size. Never keep one across requests.
 */
export type MealResolveCache = ReturnType<typeof createMealResolveCache>;

export function createMealResolveCache(
  db: Db,
  // Every order this cache will resolve, from addonItemsByOrder; an order missing from it has none.
  addonsByOrder?: Map<string, AddonItemRow[]>,
) {
  const once = requestMemo();
  return {
    cats: (planId: string) => once(`cats:${planId}`, () => forPlan(db, planId)),
    dayItems: (weekId: string, day: DayOfWeek) => once(`items:${weekId}:${day}`, () => loadDayItems(db, weekId, day)),
    weekItems: (weekId: string) => once(`weekItems:${weekId}`, () => loadWeekItems(db, weekId)),
    // Every order's picks for that menu day in one query, keyed `${orderId}:${personIndex}`.
    dayPicks: (weekId: string, day: DayOfWeek) =>
      once(`picks:${weekId}:${day}`, async () => {
        const rows = await db
          .select({ orderId: s.mealSelections.orderId, personIndex: s.mealSelections.personIndex, slot: s.dishCategories.key, pickIndex: s.mealSelections.pickIndex, dishId: s.mealSelections.dishId })
          .from(s.mealSelections)
          .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.mealSelections.categoryId))
          .where(and(eq(s.mealSelections.menuWeekId, weekId), eq(s.mealSelections.dayOfWeek, day)));
        const out = new Map<string, Pick_[]>();
        for (const { orderId, personIndex, ...pick } of rows) {
          const key = `${orderId}:${personIndex}`;
          const list = out.get(key);
          if (list) list.push(pick);
          else out.set(key, [pick]);
        }
        return out;
      }),
    sizeContext: (order: Order) => once(`size:${order.planId}:${order.mealSizeId}`, () => loadSizeContext(db, order)),
    sideRules: (weekId: string) => once(`sides:${weekId}`, () => loadSideRules(db, weekId)),
    addons: (orderId: string) =>
      addonsByOrder ? Promise.resolve(addonsByOrder.get(orderId) ?? []) : once(`addons:${orderId}`, () => addonItemsForOrder(db, orderId)),
  };
}

async function defaultPickContext(db: Db, order: Order, cache?: MealResolveCache) {
  const [[planDishIds, exclusiveDishIds, sizeRows, rules, [size]], addonRows] = await Promise.all([
    cache ? cache.sizeContext(order) : loadSizeContext(db, order),
    cache ? cache.addons(order.id) : addonItemsForOrder(db, order.id),
  ]);
  return {
    planDishIds,
    exclusiveDishIds,
    rules,
    ...buildPickContext(sizeRows, addonRows, size?.custom ?? false),
  };
}

/**
 * The extra dishes each side pick may take in a menu week (Edit meal's options, and what
 * setSelection accepts), or null when the order's meal has no side items.
 */
export async function sideChoicesForWeek(
  db: Db,
  order: Order,
  weekId: string,
  /** Each day's applied swaps: pickIndex N is the Nth row left after them, not the meal's Nth. */
  swapsFor: (day: DayOfWeek) => SwapRow[] = () => [],
): Promise<((day: DayOfWeek, category: string, pickIndex: number) => Item[]) | null> {
  const { roles, planDishIds } = await defaultPickContext(db, order);
  if (!roles) return null;
  const [rules, items] = await Promise.all([loadSideRules(db, weekId), loadWeekItems(db, weekId)]);
  return (day, category, pickIndex) =>
    sideResolver(rolesAfterSwaps(roles, swapsFor(day)), sideRulesForDay(rules, day), items.filter((i) => i.dayOfWeek === day), planDishIds)?.(category, pickIndex) ?? [];
}

export async function resolveDeliveryMeal(
  db: Db,
  order: Order,
  week: Week,
  dayOfWeek: DayOfWeek,
  person: number,
  deliveryId: string | null,
  options: { forDate?: string; eatingDate?: string; tripDate?: string; swaps?: SwapRow[]; cache?: MealResolveCache } = {},
): Promise<ResolvedCategory[]> {
  const { cache } = options;
  const [cats, items, picks] = await Promise.all([
    cache ? cache.cats(order.planId) : forPlan(db, order.planId),
    cache ? cache.dayItems(week.id, dayOfWeek) : loadDayItems(db, week.id, dayOfWeek),
    cache
      ? cache.dayPicks(week.id, dayOfWeek).then((byPerson) => byPerson.get(`${order.id}:${person}`) ?? [])
      : db.select({ slot: s.dishCategories.key, pickIndex: s.mealSelections.pickIndex, dishId: s.mealSelections.dishId })
          .from(s.mealSelections)
          .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.mealSelections.categoryId))
          .where(and(eq(s.mealSelections.orderId, order.id), eq(s.mealSelections.menuWeekId, week.id), eq(s.mealSelections.dayOfWeek, dayOfWeek), eq(s.mealSelections.personIndex, person))),
  ]);

  let swaps: SwapRow[] = options.swaps ?? [];
  if (options.swaps == null && deliveryId != null) {
    const [trip] = await db.select({ deliveryDate: s.deliveries.deliveryDate }).from(s.deliveries).where(eq(s.deliveries.id, deliveryId)).limit(1);
    const tripDate = options.tripDate ?? trip?.deliveryDate;
    const eatingDate = options.eatingDate ?? options.forDate ?? tripDate;
    const rows = await db
      .select({
        fromCategory: s.deliveryCategorySwaps.fromCategory,
        toCategory: s.deliveryCategorySwaps.toCategory,
        qtyFrom: s.deliveryCategorySwaps.qtyFrom,
        qtyTo: s.deliveryCategorySwaps.qtyTo,
        fromRow: s.deliveryCategorySwaps.fromRow,
        forDate: s.deliveryCategorySwaps.forDate,
        receiveTu: s.deliveryCategorySwaps.receiveTu,
      })
      .from(s.deliveryCategorySwaps)
      .where(eq(s.deliveryCategorySwaps.deliveryId, deliveryId))
      .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`);
    swaps = tripDate && eatingDate ? rows.filter((r) => swapAppliesTo(r.forDate, tripDate, eatingDate)) : rows;
  }

  const { planDishIds, exclusiveDishIds, maxTuByCat, liveCounts, rules, rowPlans, roles } = await defaultPickContext(db, order, cache);
  const baseCounts = liveCounts ?? order.categoryCounts ?? {};
  const sideRules = roles ? sideRulesForDay(await (cache ? cache.sideRules(week.id) : loadSideRules(db, week.id)), dayOfWeek) : new Map();
  return resolveCategoriesForDay(
    items,
    picks,
    cats,
    applySwapsToCounts(baseCounts, swaps),
    planDishIds,
    exclusiveDishIds,
    maxTuByCat,
    rules,
    rowPlansAfterSwapsFor(rowPlans, swaps),
    sideResolver(rolesAfterSwaps(roles, swaps), sideRules, items, planDishIds),
  );
}

// Batched variant of resolveDeliveryMeal for a whole week/order — one set of queries instead of
// one per (day, person). buildMealsGrid uses this rather than re-inlining the resolution.
export async function resolveDeliveryMealsForWeek(
  db: Db,
  order: Order,
  week: Week,
  persons: number,
  /** Saved swaps to resolve as if already undone (Edit meal's pending removals). */
  omitSwapPublicIds: string[] = [],
  /** Filled with each day's custom-meal row diets after that day's swaps (Edit meal's picker). */
  rowPlansByDay?: Map<DayOfWeek, RowPlansD1 | null>,
  /** Filled with each day's applied swaps (Edit meal's side choices follow them). */
  swapsByDay?: Map<DayOfWeek, SwapRow[]>,
  cache?: MealResolveCache,
): Promise<ResolvedMealsWeek> {
  const result: ResolvedMealsWeek = new Map();
  const cats = cache ? await cache.cats(order.planId) : await forPlan(db, order.planId);
  const items = cache ? await cache.weekItems(week.id) : await loadWeekItems(db, week.id);
  const picks = await db
    .select({ dayOfWeek: s.mealSelections.dayOfWeek, slot: s.dishCategories.key, personIndex: s.mealSelections.personIndex, pickIndex: s.mealSelections.pickIndex, dishId: s.mealSelections.dishId })
    .from(s.mealSelections)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.mealSelections.categoryId))
    .where(and(eq(s.mealSelections.orderId, order.id), eq(s.mealSelections.menuWeekId, week.id)));

  const { planDishIds, exclusiveDishIds, maxTuByCat, liveCounts, rules, rowPlans, roles } = await defaultPickContext(db, order, cache);
  const baseCounts = liveCounts ?? order.categoryCounts ?? {};
  const weekSides = roles ? await (cache ? cache.sideRules(week.id) : loadSideRules(db, week.id)) : null;

  const weekEnd = addDaysIso(week.weekStart, 6);
  const carrying = await carryingTrips(db, order.id, week.weekStart, weekEnd);
  // Fallback for a date no scheduled trip covers (paused/skipped row): its own row.
  const ownRows = await db
    .select({ id: s.deliveries.id, deliveryDate: s.deliveries.deliveryDate })
    .from(s.deliveries)
    .where(and(eq(s.deliveries.orderId, order.id), gte(s.deliveries.deliveryDate, week.weekStart), lte(s.deliveries.deliveryDate, weekEnd)));
  const tripIds = [...new Set([...carrying.values()].map((t) => t.id).concat(ownRows.map((r) => r.id)))];

  const omit = new Set(omitSwapPublicIds);
  const swapRows = (tripIds.length === 0 ? [] : (await Promise.all(chunks(tripIds).map((c) =>
    db
      .select({
        id: s.deliveryCategorySwaps.id,
        deliveryId: s.deliveryCategorySwaps.deliveryId,
        fromCategory: s.deliveryCategorySwaps.fromCategory,
        toCategory: s.deliveryCategorySwaps.toCategory,
        qtyFrom: s.deliveryCategorySwaps.qtyFrom,
        qtyTo: s.deliveryCategorySwaps.qtyTo,
        fromRow: s.deliveryCategorySwaps.fromRow,
        forDate: s.deliveryCategorySwaps.forDate,
        receiveTu: s.deliveryCategorySwaps.receiveTu,
      })
      .from(s.deliveryCategorySwaps)
      .where(inArray(s.deliveryCategorySwaps.deliveryId, c))
      .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`),
  ))).flat()).filter((r) => !omit.has(r.id));
  const ownByDate = new Map(ownRows.map((d) => [d.deliveryDate, d]));

  const days = [...new Set(items.map((i) => i.dayOfWeek))] as DayOfWeek[];
  for (const day of days) {
    const dayItems = items.filter((i) => i.dayOfWeek === day);
    const date = dateInWeek(week.weekStart, day);
    const trip = carrying.get(date) ?? ownByDate.get(date);
    const daySwaps = trip == null ? [] : swapRows.filter((r) => r.deliveryId === trip.id && swapAppliesTo(r.forDate, trip.deliveryDate, date));
    const counts = applySwapsToCounts(baseCounts, daySwaps);
    const dayRowPlans = rowPlansAfterSwapsFor(rowPlans, daySwaps);
    rowPlansByDay?.set(day, dayRowPlans);
    swapsByDay?.set(day, daySwaps);
    for (let person = 1; person <= persons; person++) {
      const dayPersonPicks = picks.filter((p) => p.dayOfWeek === day && p.personIndex === person);
      result.set(
        resolvedMealsWeekKey(day, person),
        resolveCategoriesForDay(
          dayItems,
          dayPersonPicks,
          cats,
          counts,
          planDishIds,
          exclusiveDishIds,
          maxTuByCat,
          rules,
          dayRowPlans,
          weekSides ? sideResolver(rolesAfterSwaps(roles, daySwaps), sideRulesForDay(weekSides, day), dayItems, planDishIds) : null,
        ),
      );
    }
  }
  return result;
}

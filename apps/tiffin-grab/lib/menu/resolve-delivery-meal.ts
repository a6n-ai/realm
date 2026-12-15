// Single source of truth for "what a subscriber receives" for a given order/week/day/person:
// buildMealsGrid must show exactly what this resolves, so any fulfillment/kitchen read
// reuses this instead of re-deriving the pick → isDefault fallback.
import { requestMemo } from "@foundry/commons";
import { loadMealSizeItems } from "@/lib/menu/meal-size-items";
import { and, asc, eq, gte, inArray, lte, notInArray } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, deliveryCategorySwaps, dishCategories, dishes, mealSelections, mealSizes, menuItems, menuWeeks, orders } from "@/db/schema";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { allowedDishIdsForMealSize, exclusiveDishIdsForPlan } from "@/lib/menu/dish-eligibility";
import { mealRulesService } from "@/lib/menu/meal-rules.service";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { applySwapsToCounts, type SwapRow } from "@/lib/menu/swap-rules";
import { swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { carryingTrips } from "@/lib/menu/trip-lookup";
import { rowPlansAfterSwaps, type RowPlans } from "@/lib/menu/row-plans";
import { addonItemsForOrder, type AddonItemRow } from "@/lib/menu/order-addon-items";
import { loadSideRules, rolesAfterSwaps, sideRulesForDay } from "@/lib/menu/side-rules";
import { addDaysIso } from "@foundry/commons/util/dates";
import { dateInWeek } from "@/lib/menu/week";
import {
  buildPickContext,
  resolveCategoriesForDay,
  resolvedMealsWeekKey,
  sideResolver,
  validateSwapStack,
  type MealItem,
  type MealPick,
  type ResolvedCategory,
  type ResolvedMealsWeek,
} from "@/lib/menu/resolve-delivery-meal.pure";

// Narrowed to the fields actually used, so both a full `orders`/`menuWeeks` row (single-day
// callers) and the lighter shapes buildMealsGrid works with satisfy this structurally.
type Order = Pick<typeof orders.$inferSelect, "id" | "planId" | "mealSizeId" | "categoryCounts">;
// weekStart is needed to map each day of the week to its calendar date, so
// resolveDeliveryMealsForWeek can look up that date's delivery row (and its swaps)
// in one batched query rather than per day.
type Week = Pick<typeof menuWeeks.$inferSelect, "id" | "weekStart">;

// Re-exported: existing server callers import the fold and pure resolution helpers from here.
export {
  applySwapsToCounts,
  resolveCategoriesForDay,
  resolvedMealsWeekKey,
  validateSwapStack,
  type ResolvedCategory,
  type ResolvedMealsWeek,
  type SwapRow,
};

type Item = MealItem;
type Pick_ = MealPick;

// Everything defaultPickContext reads except the order's own add-ons: shared by every
// order on the same plan + meal size, which is what lets MealResolveCache load it once.
function loadSizeContext(order: Order) {
  // The order's plan is usually one of the meal size's plans: read each plan's dishes once.
  const byPlan = new Map<bigint, Promise<Set<bigint>>>();
  const dishIds = (planId: bigint) => {
    if (!byPlan.has(planId)) byPlan.set(planId, exclusiveDishIdsForPlan(planId));
    return byPlan.get(planId)!;
  };
  const size = db.select({ custom: mealSizes.custom }).from(mealSizes).where(eq(mealSizes.id, order.mealSizeId)).limit(1);
  return Promise.all([
    // The union of every plan this meal size's OWN composition rows target — not
    // just the order's own plan. A meal size can carry two sabzi rows (one veg,
    // one non-veg), and both must be servable to the subscriber.
    allowedDishIdsForMealSize(order.mealSizeId, dishIds),
    dishIds(order.planId),
    loadMealSizeItems(order.mealSizeId),
    size.then(([s]) => mealRulesService.listEnabledForOrder({ planId: order.planId, mealSizeId: order.mealSizeId, custom: s?.custom ?? false })),
    size,
  ]);
}

function loadDayItems(weekId: bigint, dayOfWeek: DayOfWeek): Promise<Item[]> {
  return db
    .select({ slot: dishCategories.key, dishId: menuItems.dishId, isDefault: menuItems.isDefault, name: dishes.name, publicId: dishes.publicId, planId: dishes.planId })
    .from(menuItems)
    .innerJoin(dishes, eq(menuItems.dishId, dishes.id))
    .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
    .where(and(eq(menuItems.menuWeekId, weekId), eq(menuItems.dayOfWeek, dayOfWeek)))
    .orderBy(asc(menuItems.position));
}

/**
 * Request-scoped lookups for callers resolving a whole day of tiffins: all but picks and add-ons is shared
 * per plan and meal size. Never keep one across requests.
 */
export type MealResolveCache = ReturnType<typeof createMealResolveCache>;

export function createMealResolveCache(
  // Every order this cache will resolve, from addonItemsByOrder; an order missing from it has none.
  addonsByOrder?: Map<bigint, AddonItemRow[]>,
) {
  const once = requestMemo();
  return {
    cats: (planId: bigint) => once(`cats:${planId}`, () => dishCategoriesService.forPlan(planId)),
    dayItems: (weekId: bigint, day: DayOfWeek) => once(`items:${weekId}:${day}`, () => loadDayItems(weekId, day)),
    weekItems: (weekId: bigint) => once(`weekItems:${weekId}`, async () => loadWeekItems(weekId)),
    // Every order's picks for that menu day in one query, keyed `${orderId}:${personIndex}`.
    dayPicks: (weekId: bigint, day: DayOfWeek) =>
      once(`picks:${weekId}:${day}`, async () => {
        const rows = await db
          .select({ orderId: mealSelections.orderId, personIndex: mealSelections.personIndex, slot: dishCategories.key, pickIndex: mealSelections.pickIndex, dishId: mealSelections.dishId })
          .from(mealSelections)
          .innerJoin(dishCategories, eq(dishCategories.id, mealSelections.categoryId))
          .where(and(eq(mealSelections.menuWeekId, weekId), eq(mealSelections.dayOfWeek, day)));
        const out = new Map<string, Pick_[]>();
        for (const { orderId, personIndex, ...pick } of rows) {
          const key = `${orderId}:${personIndex}`;
          const list = out.get(key);
          if (list) list.push(pick);
          else out.set(key, [pick]);
        }
        return out;
      }),
    sizeContext: (order: Order) => once(`size:${order.planId}:${order.mealSizeId}`, () => loadSizeContext(order)),
    sideRules: (weekId: bigint) => once(`sides:${weekId}`, () => loadSideRules(weekId)),
    addons: (orderId: bigint) =>
      addonsByOrder ? Promise.resolve(addonsByOrder.get(orderId) ?? []) : once(`addons:${orderId}`, () => addonItemsForOrder(orderId)),
  };
}

async function defaultPickContext(order: Order, cache?: MealResolveCache) {
  const [[planDishIds, exclusiveDishIds, sizeRows, rules, [size]], addonRows] = await Promise.all([
    cache ? cache.sizeContext(order) : loadSizeContext(order),
    cache ? cache.addons(order.id) : addonItemsForOrder(order.id),
  ]);
  return {
    planDishIds,
    exclusiveDishIds,
    rules,
    ...buildPickContext(sizeRows, addonRows, size?.custom ?? false),
  };
}

function loadWeekItems(weekId: bigint) {
  return db
    .select({ dayOfWeek: menuItems.dayOfWeek, slot: dishCategories.key, dishId: menuItems.dishId, isDefault: menuItems.isDefault, name: dishes.name, publicId: dishes.publicId, planId: dishes.planId, image: dishes.image })
    .from(menuItems)
    .innerJoin(dishes, eq(menuItems.dishId, dishes.id))
    .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
    .where(eq(menuItems.menuWeekId, weekId))
    .orderBy(asc(menuItems.position));
}

/**
 * The extra dishes each side pick may take in a menu week (Edit meal's options, and what
 * setSelection accepts), or null when the order's meal has no side items.
 */
export async function sideChoicesForWeek(
  order: Order,
  weekId: bigint,
  /** Each day's applied swaps: pickIndex N is the Nth row left after them, not the meal's Nth. */
  swapsFor: (day: DayOfWeek) => SwapRow[] = () => [],
): Promise<((day: DayOfWeek, category: string, pickIndex: number) => Item[]) | null> {
  const { roles, planDishIds } = await defaultPickContext(order);
  if (!roles) return null;
  const [rules, items] = await Promise.all([loadSideRules(weekId), loadWeekItems(weekId)]);
  return (day, category, pickIndex) =>
    sideResolver(rolesAfterSwaps(roles, swapsFor(day)), sideRulesForDay(rules, day), items.filter((i) => i.dayOfWeek === day), planDishIds)?.(category, pickIndex) ?? [];
}

export async function resolveDeliveryMeal(
  order: Order,
  week: Week,
  dayOfWeek: DayOfWeek,
  person: number,
  // The delivery row this resolution is for, so applied swaps can be looked up.
  // null is a defensive fallback (no delivery row = no swaps possible) — every
  // real caller has one.
  deliveryId: bigint | null,
  // The eating date being resolved. Omit for the trip's own date; pass `forDate` (or the explicit
  // `eatingDate` + `tripDate` pair) for a carried day so that day's swaps (for_date) are used.
  // Explicit `swaps` may be passed directly (e.g. from resolveTripDay) so they take effect
  // even when deliveryId is null.
  // `cache`: bulk callers (kitchen sheet, labels) share one per request; see MealResolveCache.
  options: { forDate?: string; eatingDate?: string; tripDate?: string; swaps?: SwapRow[]; cache?: MealResolveCache } = {},
): Promise<ResolvedCategory[]> {
  // Scope categories by plan, as buildMealsGrid does, or a category resolves here and the grid drops it.
  const { cache } = options;
  const [cats, items, picks] = await Promise.all([
    cache ? cache.cats(order.planId) : dishCategoriesService.forPlan(order.planId),
    cache ? cache.dayItems(week.id, dayOfWeek) : loadDayItems(week.id, dayOfWeek),
    cache
      ? cache.dayPicks(week.id, dayOfWeek).then((byPerson) => byPerson.get(`${order.id}:${person}`) ?? [])
      : db.select({ slot: dishCategories.key, pickIndex: mealSelections.pickIndex, dishId: mealSelections.dishId })
        .from(mealSelections)
        .innerJoin(dishCategories, eq(dishCategories.id, mealSelections.categoryId))
        .where(and(eq(mealSelections.orderId, order.id), eq(mealSelections.menuWeekId, week.id), eq(mealSelections.dayOfWeek, dayOfWeek), eq(mealSelections.personIndex, person))),
  ]);

  let swaps: SwapRow[] = options.swaps ?? [];
  if (options.swaps == null && deliveryId != null) {
    const [trip] = await db.select({ deliveryDate: deliveries.deliveryDate }).from(deliveries).where(eq(deliveries.id, deliveryId)).limit(1);
    const tripDate = options.tripDate ?? trip?.deliveryDate;
    const eatingDate = options.eatingDate ?? options.forDate ?? tripDate;
    const rows = await db
      .select({ fromCategory: deliveryCategorySwaps.fromCategory, toCategory: deliveryCategorySwaps.toCategory, qtyFrom: deliveryCategorySwaps.qtyFrom, qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, forDate: deliveryCategorySwaps.forDate })
      .from(deliveryCategorySwaps)
      .where(eq(deliveryCategorySwaps.deliveryId, deliveryId))
      .orderBy(asc(deliveryCategorySwaps.id));
    swaps = tripDate && eatingDate ? rows.filter((r) => swapAppliesTo(r.forDate, tripDate, eatingDate)) : rows;
  }

  const { planDishIds, exclusiveDishIds, maxTuByCat, liveCounts, rules, rowPlans, roles } = await defaultPickContext(order, cache);
  const baseCounts = liveCounts ?? order.categoryCounts ?? {};
  const sideRules = roles ? sideRulesForDay(await (cache ? cache.sideRules(week.id) : loadSideRules(week.id)), dayOfWeek) : new Map();
  return resolveCategoriesForDay(
    items,
    picks,
    cats,
    applySwapsToCounts(baseCounts, swaps),
    planDishIds,
    exclusiveDishIds,
    maxTuByCat,
    rules,
    rowPlansAfterSwaps(rowPlans, swaps),
    sideResolver(rolesAfterSwaps(roles, swaps), sideRules, items, planDishIds),
  );
}

// Batched variant of resolveDeliveryMeal for a whole week/order — one set of queries instead of
// one per (day, person). buildMealsGrid uses this rather than re-inlining the resolution.
export async function resolveDeliveryMealsForWeek(
  order: Order,
  week: Week,
  persons: number,
  /** Saved swaps to resolve as if already undone (Edit meal's pending removals). */
  omitSwapPublicIds: string[] = [],
  /** Filled with each day's custom-meal row diets after that day's swaps (Edit meal's picker). */
  rowPlansByDay?: Map<DayOfWeek, RowPlans | null>,
  /** Filled with each day's applied swaps (Edit meal's side choices follow them). */
  swapsByDay?: Map<DayOfWeek, SwapRow[]>,
  cache?: MealResolveCache,
): Promise<ResolvedMealsWeek> {
  const result: ResolvedMealsWeek = new Map();
  const cats = cache ? await cache.cats(order.planId) : await dishCategoriesService.forPlan(order.planId);
  const items = cache ? await cache.weekItems(week.id) : await loadWeekItems(week.id);
  const picks = await db.select({ dayOfWeek: mealSelections.dayOfWeek, slot: dishCategories.key, personIndex: mealSelections.personIndex, pickIndex: mealSelections.pickIndex, dishId: mealSelections.dishId })
    .from(mealSelections)
    .innerJoin(dishCategories, eq(dishCategories.id, mealSelections.categoryId))
    .where(and(eq(mealSelections.orderId, order.id), eq(mealSelections.menuWeekId, week.id)));

  const { planDishIds, exclusiveDishIds, maxTuByCat, liveCounts, rules, rowPlans, roles } = await defaultPickContext(order, cache);
  const baseCounts = liveCounts ?? order.categoryCounts ?? {};
  const weekSides = roles ? await (cache ? cache.sideRules(week.id) : loadSideRules(week.id)) : null;

  // Batch-fetch this week's delivery rows (to map date -> delivery id) and every
  // swap applied to any of them, in two queries total rather than one lookup per
  // day — same "one set of queries instead of one per (day, person)" shape this
  // function already uses for items/picks.
  const weekEnd = addDaysIso(week.weekStart, 6);
  const carrying = await carryingTrips(order.id, week.weekStart, weekEnd);
  // Fallback for a date no scheduled trip covers (paused/skipped row): its own row.
  const ownRows = await db
    .select({ id: deliveries.id, deliveryDate: deliveries.deliveryDate })
    .from(deliveries)
    .where(and(eq(deliveries.orderId, order.id), gte(deliveries.deliveryDate, week.weekStart), lte(deliveries.deliveryDate, weekEnd)));
  const tripIds = [...new Set([...carrying.values()].map((t) => t.id).concat(ownRows.map((r) => r.id)))];

  const swapRows = tripIds.length === 0 ? [] : await db
    .select({ deliveryId: deliveryCategorySwaps.deliveryId, fromCategory: deliveryCategorySwaps.fromCategory, toCategory: deliveryCategorySwaps.toCategory, qtyFrom: deliveryCategorySwaps.qtyFrom, qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, forDate: deliveryCategorySwaps.forDate })
    .from(deliveryCategorySwaps)
    .where(omitSwapPublicIds.length
      ? and(inArray(deliveryCategorySwaps.deliveryId, tripIds), notInArray(deliveryCategorySwaps.publicId, omitSwapPublicIds))
      : inArray(deliveryCategorySwaps.deliveryId, tripIds))
    .orderBy(asc(deliveryCategorySwaps.id));
  const ownByDate = new Map(ownRows.map((d) => [d.deliveryDate, d]));

  const days = [...new Set(items.map((i) => i.dayOfWeek))] as DayOfWeek[];
  for (const day of days) {
    const dayItems = items.filter((i) => i.dayOfWeek === day);
    const date = dateInWeek(week.weekStart, day);
    const trip = carrying.get(date) ?? ownByDate.get(date);
    const daySwaps = trip == null ? [] : swapRows.filter((s) => s.deliveryId === trip.id && swapAppliesTo(s.forDate, trip.deliveryDate, date));
    const counts = applySwapsToCounts(baseCounts, daySwaps);
    const dayRowPlans = rowPlansAfterSwaps(rowPlans, daySwaps);
    rowPlansByDay?.set(day, dayRowPlans);
    swapsByDay?.set(day, daySwaps);
    for (let person = 1; person <= persons; person++) {
      const dayPersonPicks = picks.filter((p) => p.dayOfWeek === day && p.personIndex === person);
      result.set(
        resolvedMealsWeekKey(day, person),
        resolveCategoriesForDay(dayItems, dayPersonPicks, cats, counts, planDishIds, exclusiveDishIds, maxTuByCat, rules, dayRowPlans,
          weekSides ? sideResolver(rolesAfterSwaps(roles, daySwaps), sideRulesForDay(weekSides, day), dayItems, planDishIds) : null),
      );
    }
  }
  return result;
}

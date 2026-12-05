"use server";

import { loadMealSizeItems } from "@/lib/menu/meal-size-items";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db/client";
import { runInBackground } from "@foundry/cloud/background";
import { deliveries, deliveryCategorySwaps, deliveryFrequencies, orders, plans } from "@/db/schema";
import { assertCanManageOrder } from "@/lib/orders/access";
import { getAppSettings } from "@/lib/settings";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { buildMealsGrid } from "@/lib/menu/meals-grid";
import type { GridCell } from "@/lib/menu/grid-types";
import { listRuleTextsForOrder } from "@/lib/menu/rule-texts";
import { mealRulesService } from "@/lib/menu/meal-rules.service";
import type { MealRule } from "@/lib/menu/meal-rule-types";
import { categoryCountsFromItems, portionsByCategory, type PortionSwap } from "@/lib/menu/pick-size";
import { foldProvisionalCells, previewPortions, type PreviewBase } from "@/lib/menu/pick-preview";
import { loadCompositionContext } from "@/lib/menu/swap-options.service";
import type { TuCategory } from "@/lib/menu/format-tu";
import { swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { carryingTrips } from "@/lib/menu/trip-lookup";
import { addonItemsForOrder } from "@/lib/menu/order-addon-items";
import { rolesByCategory, type MealItemRole } from "@/lib/menu/side-rules";
import { AppError } from "@foundry/commons";
import { menuService } from "@/lib/menu/menu.service";
import { foldPicks, plainDishName, popularSince, popularThisWeek } from "@/lib/menu/customer-week";
import { weekStartFor } from "@/lib/menu/week";
import type { PlanType } from "@/db/schema/enums";
import { isQuantityOrder } from "@/lib/orders/ordering";

export type PickGrid = {
  cells: GridCell[];
  categories: { key: string; label: string; selectable: boolean; sortOrder: number }[];
  /**
   * Human portions per category for the base meal size (no swaps). Prefer
   * `portionsByDate[eatingDate]` after swaps so Pick stays consistent with Swap.
   */
  portionsBySlot: Record<string, (string | null)[]>;
  /** Swap-aware portions keyed by eating date ISO. */
  portionsByDate: Record<string, Record<string, (string | null)[]>>;
  /** Each category's dishes per eating date, including categories swaps emptied. */
  menu: Record<string, Record<string, GridCell["dishes"]>>;
  /** Menu week public id per eating date; the pick actions need it. */
  weekByDate: Record<string, string>;
  persons: number;
  /**
   * The meal rules that apply to this order, as sentences. Shown together above
   * the picker so a customer knows the limits before choosing, and highlighted
   * by `publicId` when one of them refuses a pick.
   */
  rules: { publicId: string; text: string }[];
  /** The same rules, structured, so the sheet can hide dishes a save would refuse. */
  mealRules: MealRule[];
  /** Loaded once so the sheet previews swaps locally instead of reloading the grid per tap. */
  preview: PreviewBase;
  /** Add-on rows per category: a category's last N plain rows are add-ons (pick only, no swap). */
  addonCounts: Record<string, number>;
  /** Each category's meal items in pick order, by role ("main", "side_1"): Edit meal names a second sabzi "Side". */
  rolesBySlot: Record<string, MealItemRole[]>;
  /** Dish names customers pick most, per eating date (same rule as the weekly menu). */
  popular?: Record<string, string[]>;
};

/** Each eating day's Popular dish names, ranked across the week per category and diet. */
async function popularByDate(menu: PickGrid["menu"], foodCategory: string, planType: PlanType): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const monday of new Set(Object.keys(menu).map((d) => weekStartFor(d, planType)))) {
    const [week, counts] = await Promise.all([menuService.getPublishedWeek(foodCategory, monday), menuService.dishPickCounts(popularSince(monday), foodCategory)]);
    const top = popularThisWeek(week?.items ?? [], foldPicks(counts));
    for (const [date, byCategory] of Object.entries(menu)) {
      if (weekStartFor(date, planType) !== monday) continue;
      out[date] = Object.values(byCategory).flatMap((dishes) => dishes.filter((d) => top.has(plainDishName(d.name))).map((d) => d.name));
    }
  }
  return out;
}

function mapPortions(portions: Map<string, (string | null)[]>): Record<string, (string | null)[]> {
  return Object.fromEntries([...portions.entries()].map(([k, slots]) => [k, slots]));
}

/** The meals grid for the eating days one trip covers (at most two menu weeks), trimmed so the sheet payload stays small. */
export async function loadPickGrid(
  orderId: string,
  dates: string[],
  opts: {
    /** Swaps chosen in the sheet but not written yet — folded into cells and portions. */
    provisionalSwaps?: { forDate: string; fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow?: number | null; receiveTu?: number | null }[];
    /** Applied swaps the sheet has marked for undo on Done — excluded from portions. */
    omitSwapPublicIds?: string[];
  } = {},
): Promise<{ ok: true; grid: PickGrid | null } | { error: string }> {
  try {
    await assertCanManageOrder(orderId);
    const [row] = await db
      .select({
        id: orders.id, publicId: orders.publicId, planId: orders.planId, mealSizeId: orders.mealSizeId, persons: orders.persons,
        categoryCounts: orders.categoryCounts, ordering: orders.ordering, mealSlots: orders.mealSlots, startDate: orders.startDate, durationWeeks: orders.durationWeeks, planType: plans.planType, foodCategory: plans.foodCategory,
      })
      .from(orders)
      .innerJoin(plans, eq(plans.id, orders.planId))
      .innerJoin(deliveryFrequencies, eq(orders.frequencyId, deliveryFrequencies.id))
      .where(eq(orders.publicId, orderId))
      .limit(1);
    if (!row || isQuantityOrder(row)) return { ok: true, grid: null };
    const settings = await getAppSettings();
    const grid: PickGrid = {
      cells: [],
      categories: [],
      portionsBySlot: {},
      portionsByDate: {},
      menu: {},
      weekByDate: {},
      persons: row.persons,
      rules: await listRuleTextsForOrder(row.planId, row.mealSizeId),
      mealRules: await mealRulesService.listEnabledForOrder({ planId: row.planId, mealSizeId: row.mealSizeId }),
      preview: { items: [], tu: [], appliedByDate: {}, composition: { baseCounts: {}, mealSizeItems: [], categories: [] }, pairs: [] },
      addonCounts: {},
      rolesBySlot: {},
    };

    // Natural portions from meal_size_items × category TU (formatTuHuman) — never hardcoded.
    const [sizeItems, addonItems, planCats] = await Promise.all([
      loadMealSizeItems(row.mealSizeId),
      addonItemsForOrder(row.id),
      dishCategoriesService.forPlan(row.planId),
    ]);
    // Add-on rows (extra sabzi, roti…) get their own picks and portions, after the meal's rows.
    const items = [...sizeItems, ...addonItems];
    for (const a of addonItems) grid.addonCounts[a.category] = (grid.addonCounts[a.category] ?? 0) + 1;
    grid.rolesBySlot = Object.fromEntries(rolesByCategory(sizeItems));
    const tuByKey = new Map<string, TuCategory>();
    for (const c of planCats) {
      tuByKey.set(c.key, {
        tuUnitType: c.tuUnitType,
        tuUnitSize: Number(c.tuUnitSize),
        tuUnitLabel: c.tuUnitLabel,
        selectable: c.selectable,
      });
    }
    const basePortions = portionsByCategory(items, tuByKey);
    grid.portionsBySlot = mapPortions(basePortions);

    // Option A: Active subscriptions dynamically reflect the current admin composition.
    // If live meal_size_items differ from stored categoryCounts (e.g. admin updated composition),
    // sync row.categoryCounts to the live composition so grid cells and portion slots match 1:1.
    if (items.length > 0) {
      const liveCounts = categoryCountsFromItems(items);
      const isMismatch =
        Object.keys(liveCounts).length !== Object.keys(row.categoryCounts ?? {}).length ||
        Object.entries(liveCounts).some(([k, v]) => row.categoryCounts?.[k] !== v);
      if (isMismatch) {
        row.categoryCounts = liveCounts;
        row.mealSlots = Object.keys(liveCounts);
        const { id } = row;
        const mealSlots = row.mealSlots;
        runInBackground(
          () =>
            db
              .update(orders)
              .set({ categoryCounts: liveCounts, mealSlots, updatedAt: Date.now() })
              .where(eq(orders.id, id)),
          "pick-grid-repair",
        );
      }
    }

    for (const monday of new Set(dates.map((d) => weekStartFor(d, row.planType)))) {
      // Cells must drop the same saved swaps the portions below omit, or an undone swap's rows stay swapped.
      const r = await buildMealsGrid(row, settings, monday, opts.omitSwapPublicIds ?? []);
      if (r.empty !== null) continue;
      grid.categories = r.categories;
      for (const d of r.weekDatesView) if (dates.includes(d.dateIso)) grid.weekByDate[d.dateIso] = r.releasedWeek.publicId;
      grid.cells.push(...r.grid.filter((c) => dates.includes(c.dateIso)));
      for (const d of dates) if (r.menu[d]) grid.menu[d] = r.menu[d];
    }
    if (!grid.cells.length) return { ok: true, grid: null };
    grid.popular = await popularByDate(grid.menu, row.foodCategory, row.planType);

    // Per eating day: fold that day's applied swaps so Pick portions match Swap / labels.
    const eatingDates = [...new Set(grid.cells.map((c) => c.dateIso))];
    const from = eatingDates.reduce((a, b) => (a < b ? a : b));
    const until = eatingDates.reduce((a, b) => (a > b ? a : b));
    const carrying = await carryingTrips(row.id, from, until);
    const ownRows = await db
      .select({ id: deliveries.id, deliveryDate: deliveries.deliveryDate })
      .from(deliveries)
      .where(and(eq(deliveries.orderId, row.id), gte(deliveries.deliveryDate, from), lte(deliveries.deliveryDate, until)));
    const tripIds = [...new Set([...carrying.values()].map((t) => t.id).concat(ownRows.map((r) => r.id)))];
    const swapRows = tripIds.length === 0
      ? []
      : await db
        .select({
          publicId: deliveryCategorySwaps.publicId,
          deliveryId: deliveryCategorySwaps.deliveryId,
          fromCategory: deliveryCategorySwaps.fromCategory,
          toCategory: deliveryCategorySwaps.toCategory,
          qtyFrom: deliveryCategorySwaps.qtyFrom,
          qtyTo: deliveryCategorySwaps.qtyTo, fromRow: deliveryCategorySwaps.fromRow, receiveTu: deliveryCategorySwaps.receiveTu,
          forDate: deliveryCategorySwaps.forDate,
        })
        .from(deliveryCategorySwaps)
        .where(inArray(deliveryCategorySwaps.deliveryId, tripIds)).orderBy(asc(deliveryCategorySwaps.id));
    const ownByDate = new Map(ownRows.map((d) => [d.deliveryDate, d]));
    const omit = new Set(opts.omitSwapPublicIds ?? []);
    const provisional = opts.provisionalSwaps ?? [];

    const appliedByDate = new Map<string, PortionSwap[]>();
    for (const date of eatingDates) {
      const trip = carrying.get(date) ?? ownByDate.get(date);
      appliedByDate.set(date, trip == null
        ? []
        : swapRows
          .filter((s) =>
            s.deliveryId === trip.id
            && !omit.has(s.publicId)
            && swapAppliesTo(s.forDate, trip.deliveryDate, date),
          )
          .map((s) => ({
            fromCategory: s.fromCategory,
            toCategory: s.toCategory,
            qtyFrom: s.qtyFrom,
            qtyTo: s.qtyTo,
            fromRow: s.fromRow,
            receiveTu: s.receiveTu,
          })));
    }

    const appliedRecord = Object.fromEntries(appliedByDate);
    const [composition, pairs] = await Promise.all([
      loadCompositionContext(row.mealSizeId, row.categoryCounts ?? {}, row.id),
      dishCategoriesService.swapPairsForMealSize(row.mealSizeId),
    ]);
    grid.preview = {
      items,
      tu: [...tuByKey],
      appliedByDate: appliedRecord,
      composition: { ...composition, categories: [...composition.categories] },
      pairs,
    };
    grid.cells = foldProvisionalCells({ cells: grid.cells, categories: grid.categories, base: grid.preview, provisional, menu: grid.menu });
    for (const date of eatingDates) grid.portionsByDate[date] = previewPortions(grid.preview, date, provisional);

    return { ok: true, grid };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}

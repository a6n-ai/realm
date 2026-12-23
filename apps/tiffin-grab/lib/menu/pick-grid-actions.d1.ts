import { AppError } from "@foundry/commons";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import { swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { chunks } from "@/lib/menu/batch.d1";
import { foldPicks, plainDishName, popularSince, popularThisWeek } from "@/lib/menu/customer-week";
import { forPlan, swapPairsForMealSize } from "@/lib/menu/dish-categories.d1";
import type { TuCategory } from "@/lib/menu/format-tu";
import type { GridCell } from "@/lib/menu/grid-types";
import { listEnabledForOrder, type MealRuleD1 } from "@/lib/menu/meal-rules.d1";
import { loadMealSizeItems } from "@/lib/menu/meal-size-items.d1";
import { getMealTypes } from "@/lib/menu/meal-types-settings.d1";
import { buildMealsGrid } from "@/lib/menu/meals-grid.d1";
import { dishPickCounts, getPublishedWeek, type PublishedEnv } from "@/lib/menu/menu.d1";
import { addonItemsForOrder } from "@/lib/menu/order-addon-items.d1";
import { foldProvisionalCells, previewPortions, type PreviewBase } from "@/lib/menu/pick-preview";
import { categoryCountsFromItems, portionsByCategory, type PortionSwap } from "@/lib/menu/pick-size";
import { listRuleTextsForOrder } from "@/lib/menu/rule-texts.d1";
import { rolesByCategory, type MealItemRole } from "@/lib/menu/side-rules.d1";
import { loadCompositionContext } from "@/lib/menu/swap-options.service.d1";
import { carryingTrips } from "@/lib/menu/trip-lookup.d1";
import { weekStartFor } from "@/lib/menu/week";
import { assertCanManageOrder, type Caller } from "@/lib/orders/access.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

export type PickGrid = {
  cells: GridCell[];
  categories: { key: string; label: string; selectable: boolean; sortOrder: number }[];
  portionsBySlot: Record<string, (string | null)[]>;
  portionsByDate: Record<string, Record<string, (string | null)[]>>;
  menu: Record<string, Record<string, GridCell["dishes"]>>;
  weekByDate: Record<string, string>;
  persons: number;
  rules: { publicId: string; text: string }[];
  mealRules: MealRuleD1[];
  preview: PreviewBase;
  addonCounts: Record<string, number>;
  rolesBySlot: Record<string, MealItemRole[]>;
  popular?: Record<string, string[]>;
};

async function popularByDate(
  db: Db,
  menu: PickGrid["menu"],
  foodCategory: string,
  planType: PlanType,
  env: PublishedEnv,
): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const monday of new Set(Object.keys(menu).map((d) => weekStartFor(d, planType)))) {
    const [week, counts] = await Promise.all([
      getPublishedWeek(db, foodCategory, monday, null, env),
      dishPickCounts(db, popularSince(monday), foodCategory),
    ]);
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
  db: Db,
  caller: Caller,
  orderId: string,
  dates: string[],
  opts: {
    provisionalSwaps?: { forDate: string; fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow?: number | null; receiveTu?: number | null }[];
    omitSwapPublicIds?: string[];
    now?: number;
    dishFactLines?: PublishedEnv["dishFactLines"];
  } = {},
): Promise<{ ok: true; grid: PickGrid | null } | { error: string }> {
  const now = opts.now ?? Date.now();
  try {
    await assertCanManageOrder(db, orderId, caller);
    const [row] = await db
      .select({
        id: s.orders.id,
        planId: s.orders.planId,
        mealSizeId: s.orders.mealSizeId,
        persons: s.orders.persons,
        categoryCounts: s.orders.categoryCounts,
        ordering: s.orders.ordering,
        mealSlots: s.orders.mealSlots,
        startDate: s.orders.startDate,
        durationWeeks: s.orders.durationWeeks,
        planType: s.plans.planType,
        foodCategory: s.plans.foodCategory,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
      .where(eq(s.orders.id, orderId))
      .limit(1);
    if (!row || isQuantityOrder(row)) return { ok: true, grid: null };

    const settings = await getAppSettingsD1(db, now);
    const grid: PickGrid = {
      cells: [],
      categories: [],
      portionsBySlot: {},
      portionsByDate: {},
      menu: {},
      weekByDate: {},
      persons: row.persons,
      rules: await listRuleTextsForOrder(db, row.planId, row.mealSizeId),
      mealRules: await listEnabledForOrder(db, { planId: row.planId, mealSizeId: row.mealSizeId }),
      preview: { items: [], tu: [], appliedByDate: {}, composition: { baseCounts: {}, mealSizeItems: [], categories: [] }, pairs: [] },
      addonCounts: {},
      rolesBySlot: {},
    };

    const [sizeItems, addonItems, planCats] = await Promise.all([
      loadMealSizeItems(db, row.mealSizeId),
      addonItemsForOrder(db, row.id),
      forPlan(db, row.planId),
    ]);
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

    // The live admin composition wins: sync row.categoryCounts to it so grid cells and portion slots match 1:1.
    if (items.length > 0) {
      const liveCounts = categoryCountsFromItems(items);
      const isMismatch =
        Object.keys(liveCounts).length !== Object.keys(row.categoryCounts ?? {}).length ||
        Object.entries(liveCounts).some(([k, v]) => row.categoryCounts?.[k] !== v);
      if (isMismatch) {
        row.categoryCounts = liveCounts;
        row.mealSlots = Object.keys(liveCounts);
        await db.update(s.orders).set({ categoryCounts: liveCounts, mealSlots: row.mealSlots, updatedAt: now }).where(eq(s.orders.id, row.id));
      }
    }

    for (const monday of new Set(dates.map((d) => weekStartFor(d, row.planType)))) {
      const r = await buildMealsGrid(db, row, settings, monday, opts.omitSwapPublicIds ?? [], now);
      if (r.empty !== null) continue;
      grid.categories = r.categories;
      for (const d of r.weekDatesView) if (dates.includes(d.dateIso)) grid.weekByDate[d.dateIso] = r.releasedWeek.id;
      grid.cells.push(...r.grid.filter((c) => dates.includes(c.dateIso)));
      for (const d of dates) if (r.menu[d]) grid.menu[d] = r.menu[d];
    }
    if (!grid.cells.length) return { ok: true, grid: null };

    const pubEnv: PublishedEnv = {
      mealTypes: () => getMealTypes(db),
      dishFactLines: opts.dishFactLines ?? (() => []),
      now: () => now,
    };
    grid.popular = await popularByDate(db, grid.menu, row.foodCategory, row.planType, pubEnv);

    const eatingDates = [...new Set(grid.cells.map((c) => c.dateIso))];
    const from = eatingDates.reduce((a, b) => (a < b ? a : b));
    const until = eatingDates.reduce((a, b) => (a > b ? a : b));
    const carrying = await carryingTrips(db, row.id, from, until);
    const ownRows = await db
      .select({ id: s.deliveries.id, deliveryDate: s.deliveries.deliveryDate })
      .from(s.deliveries)
      .where(and(eq(s.deliveries.orderId, row.id), gte(s.deliveries.deliveryDate, from), lte(s.deliveries.deliveryDate, until)));
    const tripIds = [...new Set([...carrying.values()].map((t) => t.id).concat(ownRows.map((r) => r.id)))];
    const swapRows = (
      await Promise.all(
        chunks(tripIds).map((c) =>
          db
            .select({
              id: s.deliveryCategorySwaps.id,
              deliveryId: s.deliveryCategorySwaps.deliveryId,
              fromCategory: s.deliveryCategorySwaps.fromCategory,
              toCategory: s.deliveryCategorySwaps.toCategory,
              qtyFrom: s.deliveryCategorySwaps.qtyFrom,
              qtyTo: s.deliveryCategorySwaps.qtyTo,
              fromRow: s.deliveryCategorySwaps.fromRow,
              receiveTu: s.deliveryCategorySwaps.receiveTu,
              forDate: s.deliveryCategorySwaps.forDate,
              createdAt: s.deliveryCategorySwaps.createdAt,
            })
            .from(s.deliveryCategorySwaps)
            .where(inArray(s.deliveryCategorySwaps.deliveryId, c))
            .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`),
        ),
      )
    ).flat();
    const ownByDate = new Map(ownRows.map((d) => [d.deliveryDate, d]));
    const omit = new Set(opts.omitSwapPublicIds ?? []);
    const provisional = opts.provisionalSwaps ?? [];

    const appliedByDate = new Map<string, PortionSwap[]>();
    for (const date of eatingDates) {
      const trip = carrying.get(date) ?? ownByDate.get(date);
      appliedByDate.set(
        date,
        trip == null
          ? []
          : swapRows
              .filter((sw) => sw.deliveryId === trip.id && !omit.has(sw.id) && swapAppliesTo(sw.forDate, trip.deliveryDate, date))
              .map((sw) => ({
                fromCategory: sw.fromCategory,
                toCategory: sw.toCategory,
                qtyFrom: sw.qtyFrom,
                qtyTo: sw.qtyTo,
                fromRow: sw.fromRow,
                receiveTu: sw.receiveTu,
              })),
      );
    }

    const appliedRecord = Object.fromEntries(appliedByDate);
    const [composition, pairs] = await Promise.all([
      loadCompositionContext(db, { id: row.id, mealSizeId: row.mealSizeId, categoryCounts: row.categoryCounts ?? {} }),
      swapPairsForMealSize(db, row.mealSizeId),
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

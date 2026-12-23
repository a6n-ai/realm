import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { SwapEnv } from "@/lib/deliveries/calendar/swaps";
import type { OrderRow } from "@/lib/deliveries/calendar/calendar";
import type { CompositionContext, MealSizeItemRow } from "./meal-validation";
import { categoryCountsFromItems } from "./pick-size";
import { countsWithoutAddons, tuSlotsByCategory } from "./composition-counts";
import type { SwapCategory, SwapPairRule } from "./swap-rules";

type Item = MealSizeItemRow & { planId: string };

export async function mealSizeItems(db: Db, mealSizeId: string): Promise<Item[]> {
  const rows = await db.select({ category: s.mealSizeItems.category, tuAmount: s.mealSizeItems.tuAmount, maxTuAmount: s.mealSizeItems.maxTuAmount, sortOrder: s.mealSizeItems.sortOrder, planId: s.mealSizeItems.planId })
    .from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, mealSizeId)).orderBy(asc(s.mealSizeItems.sortOrder));
  return rows.map((r) => ({ ...r, tuAmount: Number(r.tuAmount), maxTuAmount: r.maxTuAmount == null ? null : Number(r.maxTuAmount) }));
}

/** Categories the size's plan sells, enabled, in menu order; each with its pick TU and per-row TU from the size's own composition. */
export async function swapCategories(db: Db, mealSizeId: string, items: Item[]): Promise<Map<string, SwapCategory>> {
  const [size] = await db.select({ planId: s.mealSizes.planId, custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, mealSizeId)).limit(1);
  if (!size) return new Map();
  const cats = await db.select().from(s.dishCategories)
    .innerJoin(s.categoryPlans, eq(s.categoryPlans.categoryId, s.dishCategories.id))
    .where(and(eq(s.categoryPlans.planId, size.planId), eq(s.dishCategories.enabled, true))).orderBy(asc(s.dishCategories.sortOrder));
  const rowTu = tuSlotsByCategory(items);
  const pickTu = new Map([...rowTu].map(([category, slots]) => [category, slots[0]!]));
  return new Map(cats.map(({ dish_categories: c }) => [c.key, {
    key: c.key, pickTu: pickTu.get(c.key) ?? null, ...(rowTu.has(c.key) ? { rowTu: rowTu.get(c.key) } : {}), unitType: c.tuUnitType, unitLabel: c.tuUnitLabel, unitSize: Number(c.tuUnitSize), maxPicksPerTiffin: c.maxPicksPerTiffin,
    ...(size.custom && !pickTu.has(c.key) ? { addable: true } : {}),
  }]));
}

/** Swap pair rules for a meal size, keyed "from>to": the most specific row wins (meal size, then plan, then every plan). */
export async function pairRules(db: Db, mealSizeId: string, items: Item[]): Promise<Map<string, SwapPairRule>> {
  const planIds = [...new Set(items.map((i) => i.planId))];
  if (!planIds.length) return new Map();
  const [pairs, cats, dishCats] = await Promise.all([
    db.select().from(s.categorySwapPairs).where(and(
      or(isNull(s.categorySwapPairs.planId), inArray(s.categorySwapPairs.planId, planIds)),
      or(isNull(s.categorySwapPairs.mealSizeId), eq(s.categorySwapPairs.mealSizeId, mealSizeId)),
    )).orderBy(asc(s.categorySwapPairs.createdAt), sql`rowid`),
    db.select({ id: s.dishCategories.id, key: s.dishCategories.key }).from(s.dishCategories),
    db.selectDistinct({ category: s.dishes.category, planId: s.dishes.planId }).from(s.dishes).where(inArray(s.dishes.planId, planIds)),
  ]);
  const keyOf = new Map(cats.map((c) => [c.id, c.key]));
  const hasDish = new Set(dishCats.map((d) => `${d.category}@${d.planId}`));
  const out = new Map<string, SwapPairRule>();
  const rank = new Map<string, number>();
  for (const p of pairs) {
    const from = p.fromCategoryId == null ? undefined : keyOf.get(p.fromCategoryId);
    const to = p.toCategoryId == null ? undefined : keyOf.get(p.toCategoryId);
    if (!from || !to) continue;
    // A meal-size row stores its size's own plan, but the size reaches other plans too (non-veg sizes carry veg rows).
    const plansForRule = p.planId == null || p.mealSizeId != null ? planIds : [p.planId];
    if (!plansForRule.some((planId) => hasDish.has(`${to}@${planId}`))) continue;
    const key = `${from}>${to}`;
    const r = p.mealSizeId != null ? 2 : p.planId != null ? 1 : 0;
    if ((rank.get(key) ?? -1) >= r) continue;
    rank.set(key, r);
    out.set(key, { overrides: p.exchangeOverrides, naturalFallback: p.naturalFallback, receivesMissing: p.receivesMissing });
  }
  return out;
}

/**
 * The menu facts a swap needs, read from D1: the size's own composition rows (add-ons never enter it, so no swap can take one) and the
 * pair rules. `rowid` orders equal-time rows, since ids are random.
 */
export function d1SwapEnv(db: Db): SwapEnv {
  return {
    pairRule: async (order: OrderRow, from, to) => (await pairRules(db, order.mealSizeId, await mealSizeItems(db, order.mealSizeId))).get(`${from}>${to}`) ?? null,
    composition: async (order: OrderRow): Promise<CompositionContext> => {
      const items = await mealSizeItems(db, order.mealSizeId);
      const [cats, labels, addons] = await Promise.all([
        swapCategories(db, order.mealSizeId, items),
        db.select({ key: s.dishCategories.key, label: s.dishCategories.label }).from(s.dishCategories),
        db.select({ category: s.orderAddons.category, qty: s.orderAddons.qty }).from(s.orderAddons).where(and(eq(s.orderAddons.orderId, order.id), isNotNull(s.orderAddons.planId))),
      ]);
      const addonRows = addons.flatMap((a) => Array.from({ length: a.qty }, () => ({ category: a.category })));
      return {
        baseCounts: items.length > 0 ? categoryCountsFromItems(items) : countsWithoutAddons(order.categoryCounts ?? {}, addonRows),
        mealSizeItems: items.map(({ category, tuAmount, maxTuAmount, sortOrder }) => ({ category, tuAmount, maxTuAmount, sortOrder })),
        categories: cats,
        labels: Object.fromEntries(labels.map((l) => [l.key, l.label])),
      };
    },
  };
}

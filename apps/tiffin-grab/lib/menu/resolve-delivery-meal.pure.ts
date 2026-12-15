import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { defaultMenuItem, keepDefaultsWithinRules, maxTuPickIndex } from "@/lib/menu/default-pick";
import { isContainerCategory } from "@/lib/menu/format-tu";
import type { MealRule, MealRuleCondition } from "@/lib/menu/meal-rule-types";
import { itemsForRow, rowPlanIds, rowPlansAfterSwaps, type RowPlans } from "@/lib/menu/row-plans";
import { rolesByCategory, sideKey, sideOptions, type MealItemRole, type SideRules } from "@/lib/menu/side-rules.pure";
import { applySwapsToCounts, type SwapRow } from "@/lib/menu/swap-rules";

export type PureMealRule<Id extends bigint | string = bigint> = Omit<MealRule, "conditions"> & {
  conditions: (Omit<MealRuleCondition, "valueIds"> & { valueIds?: Id[] | null })[];
};

export type PureRowPlans<Id extends bigint | string = bigint> = Map<string, (Id[] | null)[]>;

export type MealItem<Id extends bigint | string = bigint> = {
  slot: string;
  dishId: Id;
  isDefault: boolean;
  name: string;
  publicId: string;
  planId: Id;
};

export type MealPick<Id extends bigint | string = bigint> = {
  slot: string;
  pickIndex: number;
  dishId: Id;
};

export type MealCategory = {
  key: string;
  selectable: boolean;
  label: string;
  tuUnitType?: string;
};

export type ResolvedCategory<Id extends bigint | string = bigint> = {
  category: string;
  selectable: boolean;
  label: string;
  picks: { dishId: Id; dishPublicId: string; name: string; isDefaulted: boolean }[];
  quantity: number;
};

export type ResolvedMealsWeek<Id extends bigint | string = bigint> = Map<string, ResolvedCategory<Id>[]>;

export type PickContextItem<Id extends bigint | string = bigint> = {
  category: string;
  tuAmount: string | number;
  sortOrder: number;
  planId: Id;
  fallbackPlanIds?: Id[];
  addon?: true;
  role?: MealItemRole | null;
};

// Can `next` still be applied on top of `applied`? Folds every swap already in
// play before checking the from-category balance, so several swaps can stack on
// one composition but never past what is actually there. Shared by the
// per-delivery apply path and checkout — two copies of this arithmetic is how
// the two surfaces end up disagreeing about what a customer may order.
export function validateSwapStack(
  baseCounts: Record<string, number>,
  applied: SwapRow[],
  next: SwapRow,
): { ok: true } | { ok: false; reason: string } {
  const effective = applySwapsToCounts(baseCounts, applied);
  const available = effective[next.fromCategory] ?? 0;
  if (available < next.qtyFrom) {
    return { ok: false, reason: `Not enough ${next.fromCategory} left to give up (have ${available}, need ${next.qtyFrom})` };
  }
  return { ok: true };
}

export function resolvedMealsWeekKey(day: DayOfWeek, personIndex: number): string {
  return `${day}:${personIndex}`;
}

export function rowPlansAfterSwapsFor<Id extends bigint | string = bigint>(
  rowPlans: PureRowPlans<Id> | null,
  swaps: SwapRow[],
): PureRowPlans<Id> | null {
  return rowPlansAfterSwaps(rowPlans as RowPlans | null, swaps) as PureRowPlans<Id> | null;
}

export function buildPickContext<Id extends bigint | string = bigint>(
  sizeRows: PickContextItem<Id>[],
  addonRows: PickContextItem<Id>[],
  custom: boolean,
) {
  // Add-on rows count as picks too (same default as the meal), after the meal's own rows.
  const itemRows = [...sizeRows, ...addonRows];
  const byCat = new Map<string, PickContextItem<Id>[]>();
  const liveCounts: Record<string, number> = {};
  for (const row of itemRows) {
    liveCounts[row.category] = (liveCounts[row.category] ?? 0) + 1;
    const list = byCat.get(row.category);
    if (list) list.push(row);
    else byCat.set(row.category, [row]);
  }
  const maxTuByCat = new Map<string, number>();
  for (const [category, list] of byCat) {
    const idx = maxTuPickIndex(list);
    if (idx != null) maxTuByCat.set(category, idx);
  }
  return {
    maxTuByCat,
    liveCounts: itemRows.length > 0 ? liveCounts : null,
    rowPlans: rowPlanIds(itemRows as unknown as Parameters<typeof rowPlanIds>[0], custom) as unknown as PureRowPlans<Id> | null,
    // Standard meals only: a custom meal's second sabzi is a real second sabzi.
    roles: custom ? null : rolesByCategory(sizeRows),
  };
}

/** Side picks for one day: the role of pick N, then the dishes that role's rule offers that day. */
export function sideResolver<Id extends bigint | string = bigint>(
  roles: Map<string, MealItemRole[]> | null,
  rules: SideRules<Id>,
  dayItems: MealItem<Id>[],
  planDishIds: Set<NoInfer<Id>>,
): ((category: string, pickIndex: number) => MealItem<Id>[]) | null {
  if (!roles || rules.size === 0) return null;
  return (category, pickIndex) => {
    const role = roles.get(category)?.[pickIndex - 1];
    if (!role || role === "main") return [];
    return sideOptions(rules.get(sideKey(category, role)), dayItems, planDishIds);
  };
}

// Core, pure resolution for one (day, person): default selection, stale-pick re-validation, and
// plan-membership filtering. Shared by the single-day and week-batched entry points so there is
// exactly one implementation of this logic — buildMealsGrid must call one of these two, never
// re-derive it.
export function resolveCategoriesForDay<Id extends bigint | string = bigint>(
  dayItems: MealItem<Id>[],
  dayPersonPicks: MealPick<NoInfer<Id>>[],
  cats: MealCategory[],
  counts: Record<string, number>,
  // Dish ids attached to the order's plan. A menu item whose dish is not in
  // here is simply not offered — this is the food-safety filter.
  planDishIds: Set<Id>,
  exclusiveDishIds: Set<NoInfer<Id>>,
  maxTuByCategory: Map<string, number>,
  rules: PureMealRule<NoInfer<Id>>[] = [],
  // Custom meals: pick N serves only row N's plan (see row-plans.ts). null = catalog union.
  rowPlans: PureRowPlans<NoInfer<Id>> | null = null,
  // Side picks (role side_1/side_2) of standard meals: the dishes that pick may take besides
  // its own category's (the day's dal). Its default is the one marked default, else the first;
  // empty keeps the normal default. A customer's own pick still wins.
  sideFor: ((category: string, pickIndex: number) => MealItem<NoInfer<Id>>[]) | null = null,
): ResolvedCategory<Id>[] {
  const out: ResolvedCategory<Id>[] = [];
  for (const c of cats) {
    const slotItems = dayItems.filter((i) => i.slot === c.key && planDishIds.has(i.dishId));
    // A row with its own plans (an add-on, a custom row) takes the day's dish of those plans even
    // when the meal size never composes with them (a non-veg add-on on a veg size). Meal rows stay
    // within the meal size's plans, so a veg meal row never gets chicken.
    const daySlot = dayItems.filter((i) => i.slot === c.key);
    const rowsOwnPlans = rowPlans?.get(c.key) ?? [];
    const allRowsPlanned = rowsOwnPlans.length > 0 && rowsOwnPlans.every((r) => r != null);
    if (slotItems.length === 0 && !(allRowsPlanned && daySlot.length > 0)) continue; // nothing on this plan for that slot today
    const rowItems = (pi: number) => (rowPlans?.get(c.key)?.[pi - 1] ? itemsForRow(daySlot, rowPlans as RowPlans | null, c.key, pi, slotItems.length ? slotItems : daySlot) : slotItems);
    // A category absent from the counts isn't part of this meal: 0, not 1.
    const count = counts[c.key] ?? 0;
    if (count === 0) continue;
    // Missing composition rows: treat pick 1 as the largest container.
    const maxTuPi = maxTuByCategory.get(c.key) ?? 1;
    // A custom row's own diet already decides the dish, so the exclusive-dish override is off.
    const sideItems = (pi: number) => sideFor?.(c.key, pi) ?? [];
    const rowDefault = (pi: number) => {
      const options = sideItems(pi);
      const side = options.find((i) => i.isDefault) ?? options[0];
      if (side) return side;
      const row = rowItems(pi);
      // Only a pick with its own plans (a custom row, an add-on) defaults within them; a catalog
      // meal row keeps the shared default and the exclusive-dish rule.
      return rowPlans?.get(c.key)?.[pi - 1]
        ? (row.find((i) => i.isDefault) ?? row[0]!)
        : ((defaultMenuItem(slotItems as unknown as MealItem<bigint>[], pi, { exclusiveDishIds: exclusiveDishIds as unknown as Set<bigint>, maxTuPickIndex: maxTuPi }) as unknown as MealItem<Id> | undefined) ?? slotItems[0]!);
    };

    if (!c.selectable) {
      if (isContainerCategory(c)) {
        const picks: ResolvedCategory<Id>["picks"] = [];
        for (let pi = 1; pi <= count; pi++) {
          const def = rowDefault(pi);
          picks.push({
            dishId: def.dishId,
            dishPublicId: def.publicId,
            name: def.name,
            isDefaulted: true,
          });
        }
        out.push({
          category: c.key,
          selectable: false,
          label: c.label,
          quantity: count,
          picks,
        });
      } else {
        const def = rowDefault(1);
        out.push({
          category: c.key,
          selectable: false,
          label: c.label,
          quantity: count,
          picks: [{ dishId: def.dishId, dishPublicId: def.publicId, name: def.name, isDefaulted: true }],
        });
      }
      continue;
    }

    const picks: ResolvedCategory<Id>["picks"] = [];
    for (let pi = 1; pi <= count; pi++) {
      const chosen = dayPersonPicks.find((p) => p.slot === c.key && p.pickIndex === pi);
      // If the chosen dish was removed from this day's menu (or no longer matches the plan's
      // plan membership) since the pick was made, fall back to the default dish entirely — never a
      // half-stale mix of ids/name.
      const chosenItem = chosen
        ? (rowItems(pi).find((i) => i.dishId === chosen.dishId) ?? sideItems(pi).find((i) => i.dishId === chosen.dishId))
        : undefined;
      const def = rowDefault(pi);
      const resolvedItem = chosenItem ?? def;
      picks.push({
        dishId: resolvedItem.dishId, dishPublicId: resolvedItem.publicId, name: resolvedItem.name,
        isDefaulted: !chosenItem,
      });
    }
    out.push({ category: c.key, selectable: true, label: c.label, quantity: picks.length, picks });
  }
  return keepDefaultsWithinRules(
    out as unknown as ResolvedCategory<bigint>[],
    (category, pickIndex) => {
      const slot = dayItems.filter((i) => i.slot === category && planDishIds.has(i.dishId));
      if (pickIndex == null || !rowPlans?.get(category)?.[pickIndex - 1]) return slot as unknown as MealItem<bigint>[];
      return itemsForRow(dayItems.filter((i) => i.slot === category), rowPlans as RowPlans | null, category, pickIndex, slot) as unknown as MealItem<bigint>[];
    },
    rules as unknown as MealRule[],
  ) as unknown as ResolvedCategory<Id>[];
}

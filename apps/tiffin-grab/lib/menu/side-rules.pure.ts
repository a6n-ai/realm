import type { MealItemRole } from "@/db/schema/enums";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { foldSwaps, type SwapRow } from "@/lib/menu/swap-rules";

export type { MealItemRole };

export type SideItem<Id extends bigint | string = bigint> = {
  slot: string;
  dishId: Id;
  isDefault: boolean;
  name: string;
  publicId: string;
  planId: Id;
};

export type SideRule<Id extends bigint | string = bigint> =
  | { sourceCategory: string; dish?: undefined }
  | { sourceCategory?: undefined; dish: SideItem<Id> };

/** `${categoryKey}:${role}` -> rule. */
export type SideRules<Id extends bigint | string = bigint> = Map<string, SideRule<Id>>;

export const sideKey = (category: string, role: MealItemRole) => `${category}:${role}`;

/** Each category's item roles in pick order (pick N = the Nth item by sortOrder). */
export function rolesByCategory(items: { category: string; sortOrder: number; role?: MealItemRole | null }[]): Map<string, MealItemRole[]> {
  const out = new Map<string, MealItemRole[]>();
  for (const it of items.toSorted((a, b) => a.sortOrder - b.sortOrder)) {
    const list = out.get(it.category) ?? [];
    list.push(it.role ?? "main");
    out.set(it.category, list);
  }
  return out;
}

/**
 * Roles after a day's swaps, folded like row diets (rowPlansAfterSwaps): the row given up goes and
 * later rows keep their role. Without this, swapping the 12oz main away made the 8oz side "pick 1",
 * read as a main, and it lost its dal default. A pick a swap brings in is a main.
 */
export function rolesAfterSwaps(roles: Map<string, MealItemRole[]> | null, swaps: SwapRow[]): Map<string, MealItemRole[]> | null {
  if (!roles || swaps.length === 0) return roles;
  const slots = new Map([...roles].map(([category, list]) => [category, list.map((value: MealItemRole | null, row) => ({ row, value }))]));
  const folded = foldSwaps(slots, swaps.map((s) => ({ ...s, receiveTu: null })), { sameUnit: () => false, receiveTu: () => null });
  return new Map([...folded].map(([category, rows]) => [category, rows.map((r) => r.value ?? "main")]));
}

/** The dishes a side pick may take that day besides its own category's: the fixed dish, or the source category's. */
export function sideOptions<Id extends bigint | string = bigint>(
  rule: SideRule<Id> | undefined,
  dayItems: SideItem<Id>[],
  planDishIds: Set<NoInfer<Id>>,
): SideItem<Id>[] {
  if (!rule) return [];
  if (rule.dish) return [rule.dish];
  return dayItems.filter((i) => i.slot === rule.sourceCategory && planDishIds.has(i.dishId));
}

export function sideRulesForDay<Id extends bigint | string = bigint>(
  rules: Map<DayOfWeek | "*", SideRules<Id>>,
  day: DayOfWeek,
): SideRules<Id> {
  return rules.get(day) ?? rules.get("*") ?? new Map();
}

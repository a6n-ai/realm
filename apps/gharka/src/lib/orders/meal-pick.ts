// The browser imports this file too: no database imports.
export type MealTime = { key: string; label: string; icon: string | null };
export type PickItem = { time: string; tuAmount: number };

/** What staff set in Settings > Kitchen: the fewest meals in a pick. */
export type PickRule = { minMeals: number };
export const DEFAULT_PICK_RULE: PickRule = { minMeals: 2 };

export function isValidPick(times: readonly MealTime[], picked: readonly string[], rule: PickRule = DEFAULT_PICK_RULE): boolean {
  const found = times.filter((t) => picked.includes(t.key));
  return new Set(picked).size === picked.length && found.length >= rule.minMeals && picked.every((key) => found.some((t) => t.key === key));
}

const need = (rule: PickRule) => `at least ${rule.minMeals} ${rule.minMeals === 1 ? "meal" : "meals"}`;

export const pickHint = (rule: PickRule): string => `Pick ${need(rule)}`;
export const saleHint = (rule: PickRule): string => `A size on sale needs ${need(rule)} with a dish and a delivery time`;

export function pickKey(times: readonly MealTime[], picked: readonly string[]): string {
  return times.filter((t) => picked.includes(t.key)).map((t) => t.key).join(",");
}

export function validPicks(times: readonly MealTime[], rule: PickRule): string[] {
  return times
    .reduce<string[][]>((sets, t) => sets.concat(sets.map((set) => [...set, t.key])), [[]])
    .filter((set) => isValidPick(times, set, rule))
    .map((set) => set.join(","));
}

/** The base price times the picked share of the size's meals (by amount), to the whole dirham. Money in fils. */
export function pickPrice(baseFils: number, items: readonly PickItem[], picked: readonly string[]): number {
  let all = 0;
  let chosen = 0;
  for (const item of items) {
    all += item.tuAmount;
    if (picked.includes(item.time)) chosen += item.tuAmount;
  }
  if (chosen >= all) return baseFils;
  return Math.round((baseFils * chosen) / all / 100) * 100;
}

export function pickLabel(labels: ReadonlyMap<string, string>, key: string): string {
  return key.split(",").map((k) => labels.get(k) ?? k).join(", ");
}

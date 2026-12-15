// The browser imports this file too: no database imports.
export type MealTime = { key: string; label: string; icon: string | null; main: boolean };
export type PickItem = { time: string; tuAmount: number; multiplier: number }; // multiplier x100

/** What staff set in Settings > Kitchen: the fewest meals in a pick, and the fewest main meals among them. */
export type PickRule = { minMeals: number; minMain: number };
export const DEFAULT_PICK_RULE: PickRule = { minMeals: 2, minMain: 1 };

export function isValidPick(times: readonly MealTime[], picked: readonly string[], rule: PickRule = DEFAULT_PICK_RULE): boolean {
  const found = times.filter((t) => picked.includes(t.key));
  return new Set(picked).size === picked.length && found.length >= rule.minMeals && found.filter((t) => t.main).length >= rule.minMain && picked.every((key) => found.some((t) => t.key === key));
}

const either = new Intl.ListFormat("en-GB", { type: "disjunction" });
const both = new Intl.ListFormat("en-GB", { type: "conjunction" });
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

const need = (times: readonly MealTime[], rule: PickRule) => {
  const main = times.filter((t) => t.main).map((t) => t.label.toLowerCase());
  const names = (rule.minMain >= main.length ? both : either).format(main);
  if (!rule.minMain) return `at least ${count(rule.minMeals, "meal")}`;
  return `at least ${count(rule.minMeals, "meal")}, with at least ${count(rule.minMain, "main meal")} (${names})`;
};

export const pickHint = (times: readonly MealTime[], rule: PickRule): string => `Pick ${need(times, rule)}`;
export const saleHint = (times: readonly MealTime[], rule: PickRule): string => `A size on sale needs ${need(times, rule)}`;

export function pickKey(times: readonly MealTime[], picked: readonly string[]): string {
  return times.filter((t) => picked.includes(t.key)).map((t) => t.key).join(",");
}

export function validPicks(times: readonly MealTime[], rule: PickRule): string[] {
  return times
    .reduce<string[][]>((sets, t) => sets.concat(sets.map((set) => [...set, t.key])), [[]])
    .filter((set) => isValidPick(times, set, rule))
    .map((set) => set.join(","));
}

/** Only the food part (base above the fixed cost) scales with the picked share. Money in fils. */
export function pickPrice(baseFils: number, fixedFils: number, items: readonly PickItem[], picked: readonly string[]): number {
  let all = 0;
  let chosen = 0; // x100, so it stays an integer
  for (const item of items) {
    all += item.tuAmount;
    if (picked.includes(item.time)) chosen += item.tuAmount * item.multiplier;
  }
  if (chosen === all * 100) return baseFils;
  const food = Math.max(0, baseFils - fixedFils);
  const price = Math.round((baseFils - food + (food * chosen) / (all * 100)) / 100) * 100;
  return chosen < all * 100 ? Math.min(baseFils, price) : price;
}

export function pickLabel(labels: ReadonlyMap<string, string>, key: string): string {
  return key.split(",").map((k) => labels.get(k) ?? k).join(", ");
}

// The browser imports this file too: no database imports.
export type MealTime = { key: string; label: string; icon: string | null; main: boolean };
export type PickItem = { time: string; tuAmount: number; multiplier: number }; // multiplier x100

export const MIN_PICKS = 2;

export function isValidPick(times: readonly MealTime[], picked: readonly string[]): boolean {
  const found = times.filter((t) => picked.includes(t.key));
  return new Set(picked).size === picked.length && found.length >= MIN_PICKS && found.some((t) => t.main) && picked.every((key) => found.some((t) => t.key === key));
}

const either = new Intl.ListFormat("en-GB", { type: "disjunction" });

const need = (times: readonly MealTime[]) => `at least ${MIN_PICKS} meals, with ${either.format(times.filter((t) => t.main).map((t) => t.label.toLowerCase()))}`;

export const pickHint = (times: readonly MealTime[]): string => `Pick ${need(times)}`;
export const saleHint = (times: readonly MealTime[]): string => `A size on sale needs ${need(times)}`;

export function pickKey(times: readonly MealTime[], picked: readonly string[]): string {
  return times.filter((t) => picked.includes(t.key)).map((t) => t.key).join(",");
}

export function validPicks(times: readonly MealTime[]): string[] {
  return times
    .reduce<string[][]>((sets, t) => sets.concat(sets.map((set) => [...set, t.key])), [[]])
    .filter((set) => isValidPick(times, set))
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

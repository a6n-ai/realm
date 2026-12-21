// Plain-number helpers for the dish page: shares, macro split, peer median and the warnings staff read.

export const OUTLIER_PCT = 25;
export const MIN_LINES = 3;
/** Fewer peers than this and a median says nothing. */
export const MIN_PEERS = 3;

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Whole percents of the total that add up to exactly 100 (largest remainder), all 0 when the total is 0. */
function percents(parts: readonly number[]): number[] {
  const total = parts.reduce((a, b) => a + b, 0);
  if (total <= 0) return parts.map(() => 0);
  const exact = parts.map((p) => (p / total) * 100);
  const out = exact.map(Math.floor);
  const frac = (i: number) => exact[i] - out[i];
  let left = 100 - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((_, k) => k).sort((a, b) => frac(b) - frac(a))) {
    if (left-- <= 0) break;
    out[i] += 1;
  }
  return out;
}

export const lineShares = (kcals: readonly number[]) => percents(kcals);

/** Calories from protein and carbs (4 per g) and fat (9 per g), as percent of the three. */
export function macroSplit(t: { protein: number; carbs: number; fat: number }) {
  const [protein, carbs, fat] = percents([t.protein * 4, t.carbs * 4, t.fat * 9]);
  return { protein, carbs, fat };
}

export type Warning = { kind: "no_recipe" | "few_lines" | "zero_grams" | "outlier"; text: string };

export function planWarnings(i: {
  planName: string;
  mealLabel: string;
  offered: boolean;
  lines: readonly { ingredient: string; base: number }[];
  kcal: number;
  peerMedian: number | null;
}): Warning[] {
  const out: Warning[] = [];
  if (!i.lines.length) return i.offered ? [{ kind: "no_recipe", text: `No recipe for ${i.planName} yet.` }] : out;
  if (i.lines.length < MIN_LINES) out.push({ kind: "few_lines", text: `Only ${i.lines.length} ${i.lines.length === 1 ? "ingredient" : "ingredients"} in the ${i.planName} recipe.` });
  for (const l of i.lines) if (l.base <= 0) out.push({ kind: "zero_grams", text: `${l.ingredient} has 0 g in the ${i.planName} recipe.` });
  if (i.peerMedian && i.peerMedian > 0) {
    const off = ((i.kcal - i.peerMedian) / i.peerMedian) * 100;
    if (Math.abs(off) > OUTLIER_PCT)
      out.push({ kind: "outlier", text: `Calories are ${Math.round(Math.abs(off))}% ${off > 0 ? "above" : "below"} the usual ${Math.round(i.peerMedian)} kcal for ${i.mealLabel} dishes on ${i.planName}.` });
  }
  return out;
}

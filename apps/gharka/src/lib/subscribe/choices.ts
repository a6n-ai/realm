import { isValidPick, pickKey } from "../orders/meal-pick";
import { fromIso, isDeliveryDay, startWindow, toIso } from "../plan-builder";
import { defaultSize } from "../portion-sizes/pick";
import { sizeKeySchema } from "../portion-sizes/schemas";
import { type BusinessRules, orderRules } from "../rules";
import type { SellableMealSize } from "../orders/service";

export type Offer = {
  /** `kcal` is per pickKey, like `prices`. */
  sizes: (SellableMealSize & { kcal: Record<string, [number, number]> })[];
  plans: { key: string; image: string | null }[];
  frequencies: { id: string; name: string; weekdays: string[] }[];
  durations: number[];
  /** Names the kitchen gave lengths, by days; a length without one has no entry. */
  durationLabels: Record<number, string>;
  rules: BusinessRules;
  now: number;
};

export type Choices = {
  plan: string;
  /** A portion size key. */
  portion: string;
  /** The picked meal time keys, as pickKey writes them. */
  meals: string;
  freq?: string;
  days: number;
  start: string;
};

export type ChoiceSearch = Partial<Choices>;


function parseIso(raw: unknown): Date | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = fromIso(raw);
  return Number.isNaN(d.getTime()) || toIso(d) !== raw ? null : d;
}

function parseDays(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

export function parseChoices(search: Record<string, unknown>): ChoiceSearch {
  const out: ChoiceSearch = {};
  if (typeof search.plan === "string" && search.plan.trim()) out.plan = search.plan.trim();
  // The router reads a key of digits only as a number.
  const portion = sizeKeySchema.safeParse(typeof search.portion === "number" ? String(search.portion) : search.portion);
  if (portion.success) out.portion = portion.data;
  if (typeof search.meals === "string" && search.meals.length <= 200 && /^[a-z0-9_]+(,[a-z0-9_]+)*$/.test(search.meals)) out.meals = search.meals;
  if (typeof search.freq === "string" && search.freq.trim()) out.freq = search.freq.trim();
  const days = parseDays(search.days);
  if (days !== undefined) out.days = days;
  if (parseIso(search.start)) out.start = search.start as string;
  return out;
}

// A plan has one meal size per portion; what varies inside it is which meal times are picked.
const sizeOf = <T extends SellableMealSize>(sizes: T[], c: ChoiceSearch) => sizes.find((s) => s.planKey === c.plan && s.tier === c.portion);

/** The plan and portion's size at the picked meals' price and calories; undefined when that pick is not sold. */
export function sizeFor(sizes: Offer["sizes"], c: ChoiceSearch) {
  const size = sizeOf(sizes, c);
  if (!size || !c.meals || !(c.meals in size.prices)) return undefined;
  const [kcalMin, kcalMax] = size.kcal[c.meals] ?? [0, 0];
  return { ...size, priceAed: size.prices[c.meals], kcalMin, kcalMax };
}

export const allMeals = (size: Pick<SellableMealSize, "times">) => size.times.map((t) => t.key).join(",");

export function rulesFor(offer: Offer, freq: string | undefined): BusinessRules {
  const f = freq ? offer.frequencies.find((x) => x.id === freq) : undefined;
  return orderRules(offer.rules, f?.weekdays);
}

export function missingStep(c: ChoiceSearch, offer: Offer): 1 | 2 | 3 | null {
  if (!c.plan || !offer.sizes.some((s) => s.planKey === c.plan)) return 1;
  if (!sizeFor(offer.sizes, c)) return 2;
  if (c.days === undefined || !offer.durations.includes(c.days)) return 3;
  if (offer.frequencies.length > 0 && !offer.frequencies.some((f) => f.id === c.freq)) return 3;
  const start = parseIso(c.start);
  if (!start) return 3;
  const rules = rulesFor(offer, c.freq);
  const { earliest } = startWindow(new Date(offer.now), rules);
  if (start < earliest || !isDeliveryDay(start, rules)) return 3;
  return null;
}

export function withDefaults(c: ChoiceSearch, offer: Offer): ChoiceSearch {
  const out: ChoiceSearch = {};

  const plan = c.plan && offer.sizes.some((s) => s.planKey === c.plan) ? c.plan : offer.sizes[0]?.planKey;
  if (plan) {
    out.plan = plan;
    const size = sizeOf(offer.sizes, { plan, portion: c.portion }) ?? defaultSize(offer.sizes.filter((s) => s.planKey === plan))!;
    out.portion = size.tier;
    // Checked before pickKey, which would silently drop a key this size does not have.
    const picked = c.meals?.split(",") ?? [];
    out.meals = isValidPick(size.times, picked) ? pickKey(size.times, picked) : allMeals(size);
  }

  const freq = offer.frequencies.length
    ? offer.frequencies.some((f) => f.id === c.freq)
      ? c.freq
      : offer.frequencies[0].id
    : undefined;
  if (freq) out.freq = freq;

  const days =
    c.days !== undefined && offer.durations.includes(c.days)
      ? c.days
      : offer.durations.includes(26)
        ? 26
        : offer.durations[0];
  if (days !== undefined) out.days = days;

  const rules = rulesFor(offer, freq);
  const { earliest } = startWindow(new Date(offer.now), rules);
  const start = parseIso(c.start);
  out.start = start && start >= earliest && isDeliveryDay(start, rules) ? toIso(start) : toIso(earliest);

  return out;
}

/** True when a pick the link gave is no longer on sale, so withDefaults would swap it. The start date moves by itself. */
export function changedPicks(search: ChoiceSearch, offer: Offer): boolean {
  const now = withDefaults(search, offer);
  const times = (meals: string | undefined) => meals?.split(",").sort().join(",");
  if (search.meals !== undefined && times(search.meals) !== times(now.meals)) return true;
  return (["plan", "portion", "freq", "days"] as const).some((k) => search[k] !== undefined && search[k] !== now[k]);
}

/** "2,100" or "1,950 to 2,150": what a size's recipes add up to in a day. Null while the catalogue has no calories for it. */
export function kcalText(size: { kcalMin?: number; kcalMax?: number } | undefined): string | null {
  if (!size?.kcalMax || size.kcalMax <= 0) return null;
  const n = (v: number) => Math.round(v).toLocaleString("en-US");
  const min = size.kcalMin ?? size.kcalMax;
  return n(min) === n(size.kcalMax) ? n(size.kcalMax) : `${n(min)} to ${n(size.kcalMax)}`;
}

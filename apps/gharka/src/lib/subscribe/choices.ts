import { fromIso, isDeliveryDay, MEAL_OPTIONS, type MealsId, PORTIONS, type PortionId, startWindow, TIER_OF, toIso } from "../plan-builder";
import { type BusinessRules, orderRules } from "../rules";
import type { SellableMealSize } from "../orders/service";

export type Offer = {
  sizes: (SellableMealSize & { kcalMin?: number; kcalMax?: number })[];
  plans: { key: string; image: string | null }[];
  frequencies: { id: string; name: string; weekdays: string[] }[];
  durations: number[];
  rules: BusinessRules;
  now: number;
};

export type Choices = {
  plan: string;
  portion: PortionId;
  meals: MealsId;
  freq?: string;
  days: number;
  start: string;
};

export type ChoiceSearch = Partial<Choices>;

const PORTION_OF: Record<"S" | "M" | "L", PortionId> = { S: "small", M: "medium", L: "large" };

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
  if (PORTIONS.some((p) => p.id === search.portion)) out.portion = search.portion as PortionId;
  if (MEAL_OPTIONS.some((m) => m.id === search.meals)) out.meals = search.meals as MealsId;
  if (typeof search.freq === "string" && search.freq.trim()) out.freq = search.freq.trim();
  const days = parseDays(search.days);
  if (days !== undefined) out.days = days;
  if (parseIso(search.start)) out.start = search.start as string;
  return out;
}

// The model-facing label has a middle dot; screens say it in words.
export const mealsText = (id: MealsId) => (id === "full" ? "Full day, 5 meals" : MEAL_OPTIONS.find((m) => m.id === id)!.short);

export function sizeFor<T extends SellableMealSize>(sizes: T[], c: ChoiceSearch): T | undefined {
  if (!c.plan || !c.portion || !c.meals) return undefined;
  return sizes.find((s) => s.planKey === c.plan && s.tier === TIER_OF[c.portion!] && s.meals === c.meals);
}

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

function pickSize(planSizes: SellableMealSize[], portion?: PortionId, meals?: MealsId): SellableMealSize | undefined {
  if (!planSizes.length) return undefined;
  const tier = portion ? TIER_OF[portion] : undefined;
  const has = (t?: "S" | "M" | "L", m?: MealsId) => planSizes.find((s) => (!t || s.tier === t) && (!m || s.meals === m));

  // Prefer keeping valid picks before falling back to the M / full default, then any sellable size.
  return (
    (tier && meals ? has(tier, meals) : undefined) ??
    (tier ? has(tier, "full") ?? has(tier, undefined) : undefined) ??
    (meals ? has("M", meals) ?? has(undefined, meals) : undefined) ??
    has("M", "full") ??
    has("M", undefined) ??
    has(undefined, "full") ??
    planSizes[0]
  );
}

export function withDefaults(c: ChoiceSearch, offer: Offer): ChoiceSearch {
  const out: ChoiceSearch = {};

  const plan = c.plan && offer.sizes.some((s) => s.planKey === c.plan) ? c.plan : offer.sizes[0]?.planKey;
  if (plan) {
    out.plan = plan;
    const size = pickSize(
      offer.sizes.filter((s) => s.planKey === plan),
      c.portion,
      c.meals,
    );
    if (size) {
      out.portion = PORTION_OF[size.tier];
      out.meals = size.meals;
    }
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

/** "2,100" or "1,950 to 2,150": what a size's recipes add up to in a day. Null while the catalogue has no calories for it. */
export function kcalText(size: { kcalMin?: number; kcalMax?: number } | undefined): string | null {
  if (!size?.kcalMax || size.kcalMax <= 0) return null;
  const n = (v: number) => Math.round(v).toLocaleString("en-US");
  const min = size.kcalMin ?? size.kcalMax;
  return n(min) === n(size.kcalMax) ? n(size.kcalMax) : `${n(min)} to ${n(size.kcalMax)}`;
}

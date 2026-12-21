import type { PlanBadgeData } from "../catalog/plan-badge";
import { isValidPick, pickKey } from "../orders/meal-pick";
import { defaultPick, type OrderPeriod, parseIso, type PeriodPick, resolvePick, SET_PATTERN } from "../order-periods/period";
import { firstDeliveryFrom, isDeliveryDay, startWindow, toIso } from "../plan-builder";
import { defaultSize } from "../portion-sizes/pick";
import { sizeKeySchema } from "../portion-sizes/schemas";
import { type BusinessRules, orderRules } from "../rules";
import type { SellableMealSize } from "../orders/service";

export type Offer = {
  /** `kcal` is per pickKey, like `prices`. */
  sizes: (SellableMealSize & { kcal: Record<string, [number, number]> })[];
  plans: ({ key: string; image: string | null } & PlanBadgeData)[];
  /** The periods on sale. */
  periods: OrderPeriod[];
  rules: BusinessRules;
  now: number;
};

export type Choices = {
  plan: string;
  /** A portion size key. */
  portion: string;
  /** The picked meal time keys, as pickKey writes them. */
  meals: string;
  /** An order period id, the weekday set of it (`setKey`) and how many. The day count is derived: `daysOf`. */
  period: string;
  set: string;
  count: number;
  start: string;
  /** The last day, for a custom period only. */
  end: string;
};

/** `legacy`: the link was made before order periods, so its `freq` or `days` cannot be kept. */
export type ChoiceSearch = Partial<Choices> & { legacy?: true };

function parseCount(raw: unknown): number | undefined {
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
  if (typeof search.period === "string" && search.period.length <= 64 && search.period.trim()) out.period = search.period.trim();
  if (typeof search.set === "string" && SET_PATTERN.test(search.set)) out.set = search.set;
  // Links write `n`; the app's own navigation, and the router parsing its own output, write `count`.
  const count = parseCount(search.n ?? search.count);
  if (count !== undefined) out.count = count;
  if (search.legacy === true || (search.freq ?? search.days) !== undefined) out.legacy = true;
  if (parseIso(search.start)) out.start = search.start as string;
  if (parseIso(search.end)) out.end = search.end as string;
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

export const isCustom = (periods: readonly OrderPeriod[], id: string | undefined) => periods.some((p) => p.id === id && p.unit === "custom");

export const allMeals = (size: Pick<SellableMealSize, "times">) => size.times.map((t) => t.key).join(",");

export function rulesFor(offer: Offer, set: string | undefined): BusinessRules {
  return orderRules(offer.rules, set?.split(","));
}

/** Delivery days of the picked period; undefined while the pick is not on sale. */
export const daysOf = (c: ChoiceSearch, offer: Offer): number | undefined => resolvePick(offer.periods, c, offer.rules)?.days;

export function missingStep(c: ChoiceSearch, offer: Offer): 1 | 2 | 3 | null {
  if (!c.plan || !offer.sizes.some((s) => s.planKey === c.plan)) return 1;
  if (!sizeFor(offer.sizes, c)) return 2;
  if (!resolvePick(offer.periods, c, offer.rules)) return 3;
  const start = parseIso(c.start);
  if (!start) return 3;
  const rules = rulesFor(offer, c.set);
  const { earliest } = startWindow(new Date(offer.now), rules);
  if (start < earliest || !isDeliveryDay(start, rules)) return 3;
  return null;
}

/** The plan, portion and meals the customer's choices come to on this plan: what they kept, else the plan's default size with every meal. */
function planChoices(sizes: Offer["sizes"], c: ChoiceSearch): Pick<Choices, "plan" | "portion" | "meals"> | null {
  const plan = c.plan && sizes.some((s) => s.planKey === c.plan) ? c.plan : sizes[0]?.planKey;
  if (!plan) return null;
  const size = sizeOf(sizes, { plan, portion: c.portion }) ?? defaultSize(sizes.filter((s) => s.planKey === plan))!;
  // Checked before pickKey, which would silently drop a key this size does not have.
  const picked = c.meals?.split(",") ?? [];
  return { plan, portion: size.tier, meals: isValidPick(size.times, picked, size.rule) ? pickKey(size.times, picked) : allMeals(size) };
}

/** What a plan costs and gives a day with the customer's current portion and meals, as far as that plan sells them. */
export const sizeForPlan = (sizes: Offer["sizes"], c: ChoiceSearch, plan: string) => {
  const kept = planChoices(sizes, { ...c, plan });
  return kept ? sizeFor(sizes, kept) : undefined;
};

export function withDefaults(c: ChoiceSearch, offer: Offer): ChoiceSearch {
  const out: ChoiceSearch = {};

  Object.assign(out, planChoices(offer.sizes, c));

  let start = parseIso(c.start);
  let period: PeriodPick | null = defaultPick(offer.periods, c);
  // Custom dates that have passed cannot be moved without changing the price, so the plan starts over. Passed is past the cutoff, whatever days deliver.
  if (isCustom(offer.periods, period?.period) && start && start < startWindow(new Date(offer.now), { ...offer.rules, deliveryDays: [0, 1, 2, 3, 4, 5, 6], holidays: [] }).earliest) {
    period = defaultPick(offer.periods, {});
    // The first period may be Custom itself: the old dates go either way.
    start = null;
  }
  Object.assign(out, period);

  const rules = rulesFor(offer, period?.set);
  const { earliest } = startWindow(new Date(offer.now), rules);
  if (!isCustom(offer.periods, period?.period)) {
    out.start = start && start >= earliest && isDeliveryDay(start, rules) ? toIso(start) : toIso(earliest);
  } else if (start) {
    // No day is picked for the customer. A day off moves to the next delivery day, which leaves the count as it was.
    const first = firstDeliveryFrom(start < earliest ? earliest : start, rules);
    out.start = toIso(first);
    const end = parseIso(c.end);
    // A last day that cannot be priced (too few days, too many, or fewer after a change of days) is dropped, so the customer picks it again.
    if (end && resolvePick(offer.periods, { ...period, start: out.start, end: c.end }, offer.rules)) out.end = c.end;
  }

  return out;
}

/** True when a pick the link gave is no longer on sale, so withDefaults would swap it. The start date moves by itself. */
export function changedPicks(search: ChoiceSearch, offer: Offer): boolean {
  const now = withDefaults(search, offer);
  const times = (meals: string | undefined) => meals?.split(",").sort().join(",");
  if (search.meals !== undefined && times(search.meals) !== times(now.meals)) return true;
  return Boolean(search.legacy) || (["plan", "portion", "period", "set", "count", "end"] as const).some((k) => search[k] !== undefined && search[k] !== now[k]);
}

/** "2,100" or "1,950 to 2,150": what a size's recipes add up to in a day. Null while the catalogue has no calories for it. */
export function kcalText(size: { kcalMin?: number; kcalMax?: number } | undefined): string | null {
  if (!size?.kcalMax || size.kcalMax <= 0) return null;
  const n = (v: number) => Math.round(v).toLocaleString("en-US");
  const min = size.kcalMin ?? size.kcalMax;
  return n(min) === n(size.kcalMax) ? n(size.kcalMax) : `${n(min)} to ${n(size.kcalMax)}`;
}

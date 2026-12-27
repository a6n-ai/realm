import { effectivePrice, type PricingSelections } from "@/lib/pricing";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { listableMealSizes, mealSizeAddons, type CatalogAddon, type ClientCatalogSnapshot } from "@/lib/catalog/types";
import { eatingDaysError, frequencyFits, MON_FRI, planDaysError, WEEK_DAYS, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { styleOptionFits } from "@/lib/catalog/meal-styles";
import { deliveryOptionFits } from "@/lib/catalog/plan-type";
import { dropOffCatalog, validDropOff } from "@/lib/catalog/drop-off";
import { categoryRules } from "@/lib/catalog/category-rules";
import { splitError, type DraftDishPick } from "@/lib/orders/ordering";

export interface WizardSelections extends PricingSelections {
  planKey: string | null;
  /** Meal plans only; omitted when empty. `delivery` is the 0-based index into the planned deliveries. */
  dishPicks?: DraftDishPick[];
}

export type WizardOrigin = "subscribe" | "renew" | "trial";

/** One person per order; weekend tiffins ship with Friday's delivery (see `orderDeliveryDays`/`materializeDeliveries`). */
export const FIXED_PERSONS = 1;

export const DEFAULT_EATING_DAYS: DayOfWeek[] = [...MON_FRI];

const pickedSize = (catalog: Partial<ClientCatalogSnapshot>, s: WizardSelections) => catalog.mealSizes?.find((m) => m.publicId === s.mealSizeId);

/** Frequencies a customer may pick: active rows (already filtered upstream) that define delivery days. With a
 *  cart, only those that deliver on the picked size's allowed days (e.g. MWF, not Mon-Fri, for non-veg only). */
export const selectableFrequencies = (catalog: ClientCatalogSnapshot, s?: WizardSelections) =>
  catalog.frequencies.filter((f) => f.weekdays?.length && (!s || (styleOptionFits(f, pickedSize(catalog, s)) && frequencyFits(f.weekdays as DayOfWeek[], mealAllowedDays(catalog, s)) && deliveryOptionFits(f.foodCategory, selectionFoodCategory(catalog, s)))));

export const selectionFoodCategory = (catalog: Partial<ClientCatalogSnapshot>, s: WizardSelections) => catalog.plans?.find((p) => p.key === s.planKey)?.foodCategory;

const planRulesOf = (catalog: Partial<ClientCatalogSnapshot>, s: WizardSelections) => categoryRules(catalog, selectionFoodCategory(catalog, s) ?? "tiffin");

export const tiffinBounds = (catalog: Pick<ClientCatalogSnapshot, "minTiffinsPerWeek" | "maxTiffinsPerWeek">) => ({
  min: catalog.minTiffinsPerWeek ?? APP_DEFAULTS.minTiffinsPerWeek,
  max: catalog.maxTiffinsPerWeek ?? APP_DEFAULTS.maxTiffinsPerWeek,
});

export function offeredAddons(catalog: ClientCatalogSnapshot | undefined, s: WizardSelections): CatalogAddon[] {
  const meal = catalog?.mealSizes.find((m) => m.publicId === s.mealSizeId);
  if (!catalog || !meal || meal.trial) return [];
  return mealSizeAddons(catalog);
}

export function pickedAddons(catalog: ClientCatalogSnapshot | undefined, s: WizardSelections): { name: string; qty: number }[] {
  if (!s.addonSelections?.length) return [];
  const byKey = new Map(offeredAddons(catalog, s).map((a) => [a.key, a]));
  return (s.addonSelections ?? []).flatMap(({ key, qty }) => {
    const a = byKey.get(key);
    return a ? [{ name: a.name, qty }] : [];
  });
}

/** True when the picked size is a trial, so the wizard skips Schedule. */
export function selectionIsTrial(catalog: ClientCatalogSnapshot, s: WizardSelections): boolean {
  if (s.mealSizeId === "") return false;
  return catalog.mealSizes?.find((m) => m.publicId === s.mealSizeId)?.trial === true;
}

/** What the customer still needs to do before the current step's button works; null = good to go. */
export function nextBlockedReason(step: number, catalog: ClientCatalogSnapshot, s: WizardSelections): string | null {
  if (step === 0) return s.planKey == null ? "Choose a baseline plan to continue." : null;
  if (step === 1) return s.mealSizeId === "" ? "Pick a size to see your price." : null;
  if (step === 2 && selectionIsTrial(catalog, s)) return null;
  if (step === 2) {
    const err = scheduleError(catalog, s);
    if (err) return err.endsWith(".") ? err : `${err}.`;
    return null;
  }
  if (s.mealSizeId === "") return "Pick a meal size on the Bundle step to continue.";
  if (selectionIsTrial(catalog, s) && (s.trialDays == null || s.trialDays < 1)) return planRulesOf(catalog, s).ordering === "quantity" ? "Choose how many trial meals to continue." : "Choose how many trial days to continue.";
  if (!s.startDate) return "Choose a start date to continue.";
  if (!selectionIsTrial(catalog, s) && catalog.durations?.length && !catalog.durations.some((d) => d.weeks === s.durationWeeks)) return "Choose a plan length to continue.";
  return null;
}

export function scheduleError(catalog: ClientCatalogSnapshot, s: WizardSelections): string | null {
  const row = selectableFrequencies(catalog).find((f) => f.key === s.frequencyKey);
  if (!row || !styleOptionFits(row, pickedSize(catalog, s))) return "Choose a delivery frequency";
  const rules = planRulesOf(catalog, s);
  if (rules.ordering === "quantity") {
    const weekdays = row.weekdays as DayOfWeek[];
    return weekdays.length > 2 ? "Choose a delivery option" : splitError(s.unitsPerDelivery ?? [], { deliveryDays: weekdays.length, ...rules.limits, trial: false });
  }
  return eatingDaysError(row.weekdays as DayOfWeek[], s.eatingDays ?? [], tiffinBounds(catalog))
    ?? planDaysError({
      eatingDays: s.eatingDays ?? [],
      frequencyWeekdays: row.weekdays as DayOfWeek[],
      servesWeekends: servesWeekends(catalog, s),
      allowed: mealAllowedDays(catalog, s),
      trial: false,
    });
}

/** The picked size's allowed days (Catalog → Meal sizes); null = every day, or no size picked yet. */
export function mealAllowedDays(catalog: Partial<ClientCatalogSnapshot>, s: WizardSelections): DayOfWeek[] | null {
  return catalog.mealSizes?.find((m) => m.publicId === s.mealSizeId)?.allowedDays ?? null;
}

/** Unknown size (not picked yet) doesn't block weekends; createOrder re-checks the real one. */
export function servesWeekends(catalog: ClientCatalogSnapshot, s: WizardSelections): boolean {
  return catalog.mealSizes?.find((m) => m.publicId === s.mealSizeId)?.servesWeekends ?? true;
}

/** The offered length closest to `weeks`; a tie takes the shorter, so the price never rises unseen. */
export function nearestOfferedWeeks(offered: readonly { weeks: number }[], weeks: number): number | null {
  let best: number | null = null;
  for (const { weeks: w } of offered) {
    if (best == null || Math.abs(w - weeks) < Math.abs(best - weeks) || (Math.abs(w - weeks) === Math.abs(best - weeks) && w < best)) best = w;
  }
  return best;
}

/**
 * A renewed or saved cart can name something the catalog no longer offers (imported 3/5/7-week length, retired size,
 * switched-off add-on), and pricing then throws.
 * Run every cart through this first: a stale length snaps to the nearest offered, a stale add-on/drop-off drops, a
 * stale meal size or frequency clears.
 */
export function reconcileSelections(catalog: Partial<ClientCatalogSnapshot>, s: WizardSelections): WizardSelections {
  const next = { ...s };
  const plan = catalog.plans?.find((p) => p.key === s.planKey);
  if (catalog.plans && s.planKey != null && !plan) next.planKey = null;
  if (catalog.mealSizes && next.mealSizeId !== "") {
    const ok = listableMealSizes(catalog.mealSizes, next.mealSizeId).some((m) => m.publicId === next.mealSizeId && m.planKey === next.planKey);
    if (!ok) next.mealSizeId = "";
  }
  // A frequency that no longer fits the size's allowed days clears too. Eating days are left as they are on
  // purpose: a quick renew of an old Mon-Fri cart then fails scheduleError and opens the full builder, instead of
  // silently renewing with fewer tiffins.
  const allowed = mealAllowedDays(catalog, next);
  if (catalog.frequencies && next.frequencyKey !== "" && !catalog.frequencies.some((f) => f.key === next.frequencyKey && f.weekdays?.length && styleOptionFits(f, pickedSize(catalog, next)) && frequencyFits(f.weekdays as DayOfWeek[], allowed) && deliveryOptionFits(f.foodCategory, selectionFoodCategory(catalog, next)))) {
    next.frequencyKey = "";
  }
  if (catalog.durations?.length && !catalog.durations.some((d) => d.weeks === next.durationWeeks)) {
    next.durationWeeks = nearestOfferedWeeks(catalog.durations, next.durationWeeks) ?? next.durationWeeks;
  }
  if (!Number.isInteger(next.persons) || next.persons < 1) next.persons = FIXED_PERSONS;
  if (plan && !next.mealSlots?.length) next.mealSlots = plan.offeredSlots;
  if (catalog.plans && next.addonSelections?.length) {
    const offered = new Map(offeredAddons(catalog as ClientCatalogSnapshot, next).map((a) => [a.key, a]));
    next.addonSelections = next.addonSelections.flatMap(({ key, qty }) => {
      const a = offered.get(key);
      return a && Number.isInteger(qty) && qty >= 1 ? [{ key, qty: Math.min(qty, a.maxQty) }] : [];
    });
  }
  if (next.deliveryTagId || next.deliveryStrategyIds?.length) {
    const v = validDropOff(dropOffCatalog(catalog.deliveryCharges, catalog.waivers), { tagId: next.deliveryTagId ?? null, strategyIds: next.deliveryStrategyIds ?? [] });
    next.deliveryTagId = v.tagId;
    next.deliveryStrategyIds = v.strategyIds;
  }
  if (next.addressTagId && !catalog.deliveryCharges?.addressTags.some((a) => a.id === next.addressTagId)) next.addressTagId = null;
  return next;
}

export function firstBlockedStep(catalog: ClientCatalogSnapshot, s: WizardSelections): number | null {
  for (let step = 0; step <= 3; step++) if (nextBlockedReason(step, catalog, s) != null) return step;
  return null;
}

export const initialSelections: WizardSelections = {
  planKey: null,
  mealSizeId: "",
  frequencyKey: "",
  eatingDays: DEFAULT_EATING_DAYS,
  persons: 1,
  // Filled from the plan's categories (see StepBaseline) only to satisfy the pricing guard; dishes are picked per delivery.
  mealSlots: [],
  includeSaturday: false,
  includeSunday: false,
  durationWeeks: 1,
  startDate: "",
  addonSelections: [],
};

/**
 * A staff estimate link (`/subscribe?p=veg&m=msz_x&f=5_day&w=4&c=EXTRA5`), kept short for WhatsApp: one-letter keys,
 * days as digits (1 = Mon), defaults left out.
 * Every value is re-checked against the live catalog, so a stale or edited link only drops what no longer exists.
 */
export const QUOTE_PARAMS = ["p", "m", "f", "d", "w", "a", "c", "k", "u"] as const;
export type QuoteParams = Partial<Record<(typeof QUOTE_PARAMS)[number], string>>;

export function quoteLinkQuery(s: { planKey: string; mealSizeId: string; frequencyKey: string; eatingDays: string[]; durationWeeks: number; addonSelections?: { key: string; qty: number }[]; codes: string[]; coins?: number; unitsPerDelivery?: number[] }): string {
  const q = new URLSearchParams({ p: s.planKey, m: s.mealSizeId, f: s.frequencyKey });
  const days = WEEK_DAYS.filter((d) => s.eatingDays.includes(d));
  if (days.join() !== DEFAULT_EATING_DAYS.join()) q.set("d", days.map((d) => WEEK_DAYS.indexOf(d) + 1).join(""));
  if (s.durationWeeks !== 1) q.set("w", String(s.durationWeeks));
  if (s.addonSelections?.length) q.set("a", s.addonSelections.map((a) => `${a.key}:${a.qty}`).join(","));
  if (s.codes.length) q.set("c", s.codes.join(","));
  if (s.coins && s.coins > 0) q.set("k", String(s.coins));
  if (s.unitsPerDelivery?.length) q.set("u", s.unitsPerDelivery.join(","));
  // Commas and colons read fine in a link; keep them literal so the WhatsApp text stays short.
  return q.toString().replace(/%2C/g, ",").replace(/%3A/g, ":");
}

export function selectionsFromQuote(catalog: ClientCatalogSnapshot, q: QuoteParams): WizardSelections | null {
  if (!q.p) return null;
  const days = [...new Set((q.d ?? "").split(""))].flatMap((n) => {
    const d = WEEK_DAYS[Number(n) - 1];
    return d ? [d] : [];
  });
  const addonSelections = (q.a ?? "").split(",").flatMap((pair) => {
    const [key, n] = pair.split(":");
    const qty = Number(n);
    return key && Number.isInteger(qty) ? [{ key, qty }] : [];
  });
  const weeks = Number(q.w);
  const picks = reconcileSelections(catalog, {
    ...initialSelections,
    planKey: q.p,
    mealSizeId: q.m ?? "",
    frequencyKey: q.f ?? "",
    eatingDays: days.length ? days : DEFAULT_EATING_DAYS,
    includeSaturday: days.includes("sat"),
    includeSunday: days.includes("sun"),
    durationWeeks: Number.isInteger(weeks) && weeks > 0 ? weeks : 1,
    addonSelections,
  });
  const split = /^[1-9]\d?(,[1-9]\d?)?$/.test(q.u ?? "") ? q.u!.split(",").map(Number) : null;
  if (!split || picks.planKey == null || planRulesOf(catalog, picks).ordering !== "quantity") return picks;
  return { ...picks, eatingDays: [], unitsPerDelivery: split };
}

// Codes are only typed into checkout's coupon field; shape-checked here so a mangled link can't
// smuggle anything else, and capped like the field itself.
export function quoteCodes(q: QuoteParams): string[] {
  const codes = (q.c ?? "").split(",").map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z0-9-]{2,40}$/.test(c));
  return [...new Set(codes)].slice(0, 5);
}

export function quoteCoins(q: QuoteParams): number {
  const n = Number(q.k);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Signed-in "new order": the full stepper (`?full=1`), never Quick Renew, carrying any estimate-link picks and the link's meal style. */
export function newOrderHref(params: (QuoteParams & { style?: string }) | URLSearchParams): string {
  const q = quoteQuery(params);
  const style = params instanceof URLSearchParams ? params.get("style") : params.style;
  return `/me/renew?full=1${q ? `&${q.slice(1)}` : ""}${style ? `&style=${encodeURIComponent(style)}` : ""}`;
}

export function quoteQuery(params: QuoteParams | URLSearchParams): string {
  const get = (k: string) => (params instanceof URLSearchParams ? params.get(k) : params[k as keyof QuoteParams]);
  const out = new URLSearchParams();
  for (const k of QUOTE_PARAMS) {
    const v = get(k);
    if (v) out.set(k, v);
  }
  const s = out.toString();
  return s ? `?${s}` : "";
}

/** "5 Item Thali — Regular · $11.00/tiffin": the bottom bar's note from the bundle step until payment, so the pick stays in view. */
/** What the whole plan costs. It sits beside the listed per-unit price, which Google Merchant matches against. */
export function planTotalNote(
  catalog: ClientCatalogSnapshot,
  s: Pick<WizardSelections, "mealSizeId" | "durationWeeks">,
  result: { total: number; taxTotal: number; tiffinCount: number },
  money: (n: number) => string,
): string {
  const m = catalog.mealSizes.find((x) => x.publicId === s.mealSizeId);
  const unit = categoryRules(catalog, catalog.plans.find((p) => p.key === m?.planKey)?.foodCategory ?? "tiffin").unit;
  const weeks = m?.trial ? "" : `, ${s.durationWeeks} week${s.durationWeeks === 1 ? "" : "s"}`;
  return `${result.tiffinCount} ${unit}${result.tiffinCount === 1 ? "" : "s"}${weeks}: ${money(result.total)}${result.taxTotal > 0 ? " with tax" : " before tax"}`;
}

export function mealNote(catalog: ClientCatalogSnapshot | null | undefined, s: Pick<WizardSelections, "mealSizeId">): string | undefined {
  const m = catalog?.mealSizes.find((x) => x.publicId === s.mealSizeId);
  if (!m) return undefined;
  const price = m.discountType === "none" ? m.basePrice : effectivePrice(m.basePrice, m);
  const unit = categoryRules(catalog!, catalog!.plans?.find((p) => p.key === m.planKey)?.foodCategory ?? "tiffin").unit;
  return Number.isFinite(price) ? `${m.name} · $${price.toFixed(2)}/${unit}` : m.name;
}

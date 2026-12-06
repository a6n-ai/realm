import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import { listableMealSizes, type CatalogSnapshot } from "@/lib/catalog/types";
import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { effectivePrice } from "@/lib/pricing";
import { formatMoney } from "@foundry/commons";
import { ofCategory } from "@/lib/pricing/discounts";
import { catalogForCategory, categoryRules } from "@/lib/catalog/category-rules";

export const hourLabel = (h: number) =>
  dateTimeFormat("en-CA", { hour: "numeric", timeZone: "UTC" }).format(Date.UTC(2026, 0, 1, h)).replace(/\./g, "").toUpperCase();

/** Lowest live per-tiffin rate across orderable plans (the "from" figure), or null. */
export function lowestRate(snapshot: CatalogSnapshot): number | null {
  const catalog = catalogForCategory(snapshot);
  const plans = publicPlans(catalog.plans).filter((p) => !isComingSoon(p.key));
  const rates = listableMealSizes(catalog.mealSizes)
    .filter((m) => !m.trial && plans.some((p) => p.key === m.planKey))
    .map((m) => effectivePrice(m.basePrice, m));
  return rates.length ? Math.min(...rates) : null;
}

export function biggestDurationOff(catalog: CatalogSnapshot, foodCategory = "tiffin"): number | null {
  const off = ofCategory(catalog.discounts, foodCategory).filter((d) => d.kind === "duration" && d.percent > 0).map((d) => d.percent);
  return off.length ? Math.max(...off) : null;
}

export type TrialOffer = { href: string; maxDays: number; rate: number };

/** "one day" / "up to 3 days": how long the trial runs, for "Try … first". */
export const trialLength = (t: TrialOffer) => (t.maxDays === 1 ? "one day" : `up to ${t.maxDays} days`);

/** The open trial: its cheapest size on an orderable plan, linked as a quote so the wizard opens
 *  on the trial's Start step after sign-in. Null when trials are off or no trial size is listed. */
export function trialOffer(snapshot: CatalogSnapshot, settings: { maxDays: number | null; weekdays: readonly string[] }): TrialOffer | null {
  const catalog = catalogForCategory(snapshot);
  if (settings.maxDays == null || settings.maxDays < 1 || settings.weekdays.length === 0) return null;
  const plans = publicPlans(catalog.plans).filter((p) => !isComingSoon(p.key));
  const [best] = listableMealSizes(catalog.mealSizes)
    .filter((m) => m.trial && plans.some((p) => p.key === m.planKey))
    .map((m) => ({ m, rate: effectivePrice(m.basePrice, m) }))
    .sort((a, b) => a.rate - b.rate);
  if (!best) return null;
  const q = new URLSearchParams({ p: best.m.planKey, m: best.m.publicId });
  return { href: `/subscribe?${q}`, maxDays: settings.maxDays, rate: best.rate };
}

/** Free when there is no base charge. A paid drop-off (Upstairs) is an option the customer picks at checkout,
 *  so delivery stays free; copy names it through paidDropOff so nobody meets it by surprise. Conditional
 *  waivers don't count, so copy never promises free delivery to someone who would pay it. */
export function deliveryIsFree(catalog: CatalogSnapshot, foodCategory = "tiffin"): boolean {
  const dc = catalog.deliveryCharges;
  return !dc || (categoryRules(catalog, foodCategory).baseDeliveryCharge ?? dc.baseCharge) <= 0;
}

/** The cheapest optional paid drop-off ({ name: "Upstairs", charge: 1.5 }), or null when every drop-off is free. */
export function paidDropOff(catalog: CatalogSnapshot): { name: string; charge: number } | null {
  const paid = (catalog.deliveryCharges?.deliveryStrategies ?? []).filter((s) => s.active && s.chargeValue > 0);
  const cheapest = paid.sort((a, b) => a.chargeValue - b.chargeValue)[0];
  return cheapest ? { name: cheapest.name, charge: cheapest.chargeValue } : null;
}

/** "$10" or "$10.40" in the market's currency: short enough for a page title. */
export function shortMoney(amount: number, currency: string): string {
  return formatMoney(amount, currency, { whole: Number.isInteger(amount) });
}

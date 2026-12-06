import { BRAND_NAME } from "@/lib/brand";
import { MON_FRI, WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { dashless } from "@/components/landing/public-shell";
import { type MathFrequency, type MathLength, type MathPlan } from "@/components/landing/price-math";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { catalogForCategory } from "@/lib/catalog/category-rules";
import { listableMealSizes } from "@/lib/catalog/types";
import { effectivePrice } from "@/lib/pricing";
import { tiffinBounds } from "@/lib/wizard/selections";
import { hasEatingTiers, ofCategory, savePct } from "@/lib/pricing/discounts";
import { liveFrequencies } from "@/lib/landing/live-frequencies";
import { breadcrumbJsonLd, jsonLdScript, pricingJsonLd } from "@/lib/landing/business-jsonld";
import { publicOrigin } from "@/lib/routing/apex";
import { listedSizes } from "@/lib/google/merchant/products";
import { loadImages } from "@/lib/google/merchant/details-store";
import { biggestDurationOff, deliveryIsFree, lowestRate, shortMoney, trialOffer } from "@/lib/landing/live-figures";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { getAppSettings } from "@/lib/settings";
import { isWeekendDay } from "@foundry/commons/util/dates";
import type { PageText } from "@/lib/landing/meta";

const DIET_LABEL: Record<string, string> = { veg: "Veg", "non-veg": "Non-veg" };

// Plans live on this page too (/plans redirects here), so the copy names both.
export async function pricingPageText(): Promise<PageText> {
  const [catalog, { currency }] = await Promise.all([loadCatalogSnapshot().then((c) => catalogForCategory(c)), getAppSettings()]);
  const rate = lowestRate(catalog);
  const off = biggestDurationOff(catalog);
  const title = rate != null ? `Tiffin Plans & Prices in Toronto, from ${shortMoney(rate, currency)} | ${BRAND_NAME}` : `Tiffin Plans & Prices in Toronto & GTA | ${BRAND_NAME}`;
  const saving = off != null ? `, up to ${off}% off longer plans` : "";
  const delivery = deliveryIsFree(catalog) ? ", and free GTA delivery" : "";
  return { title, path: "/pricing", description: `Veg and non-veg plans with every meal size, what's in it and its calories. One rate per tiffin${saving}${delivery}.` };
}
export async function pricingPageData() {
  const [catalog, trialSettings, { currency, maxDiscountPct }, images] = await Promise.all([loadCatalogSnapshot().then((c) => catalogForCategory(c)), getTrialSettings(), getAppSettings(), loadImages()]);
  const origin = publicOrigin();
  const offers = pricingJsonLd(catalog, origin, currency);
  const trial = trialOffer(catalog, trialSettings);
  const sizes = listableMealSizes(catalog.mealSizes);
  // Sizes with a page of their own: exactly the ones Merchant Center lists.
  const sized = new Set(listedSizes(catalog, trialSettings).map((s) => s.key));
  const plans = publicPlans(catalog.plans)
    .filter((p) => !isComingSoon(p.key))
    // Trial sizes lead each plan's list (the way in), then the rest cheapest first, so it reads as a ladder.
    .map((p) => ({ ...p, sizes: sizes.filter((m) => m.planKey === p.key).sort((a, b) => Number(b.trial) - Number(a.trial) || effectivePrice(a.basePrice, a) - effectivePrice(b.basePrice, b)) }))
    .filter((p) => p.sizes.length > 0);
  // A duration discount names either a floor (minWeeks) or one duration row.
  const weeksOff = ofCategory(catalog.discounts)
    .filter((d) => d.kind === "duration" && d.percent > 0)
    .map((d) => {
      const weeks = d.minWeeks ?? catalog.durations.find((x) => x.publicId === d.targetPublicId)?.weeks;
      return weeks == null ? null : { key: d.key, percent: d.percent, label: d.minWeeks != null ? `${weeks} weeks or more` : `${weeks} weeks` };
    })
    .filter((d) => d != null)
    .sort((a, b) => parseInt(a.label) - parseInt(b.label));

  // Live calculator data: each size's real rate and the days it can be eaten (its allowed days; no
  // weekend for sizes without a weekend dish), and each plan length's best duration discount (Home's rule).
  // The calculator prices a plan, as the plan builder does: the trial has its own card (and its own
  // day rules, Mon to Fri), so it stays out, and the calculator opens on a size that serves every day.
  const mathPlans: MathPlan[] = plans.map((p) => ({
    key: p.key,
    label: DIET_LABEL[p.key] ?? p.name,
    sizes: p.sizes.filter((m) => !m.trial).map((m) => ({
      id: m.publicId,
      name: dashless(m.name),
      rate: effectivePrice(m.basePrice, m),
      days: (m.allowedDays && m.allowedDays.length > 0 ? m.allowedDays : WEEK_DAYS).filter((d) => m.servesWeekends || (!isWeekendDay(d))),
    })),
  }));
  const maxPct = catalog.maxDiscountPct ?? maxDiscountPct;
  const bounds = tiffinBounds(catalog);
  const weeksList = [...new Set(catalog.durations.map((d) => d.weeks))].sort((a, b) => a - b);
  // Delivery frequencies as the kitchen defines them (fixed weekdays), each with its delivery discount per plan length.
  const frequencies: MathFrequency[] = liveFrequencies(catalog.frequencies ?? [], plans)
    .map((f) => ({
      id: f.publicId,
      key: f.key,
      name: f.name,
      days: f.weekdays!.filter((d): d is DayOfWeek => (WEEK_DAYS as readonly string[]).includes(d)),
      off: Object.fromEntries(weeksList.map((w) => [w, savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, w)])),
      tiered: hasEatingTiers(ofCategory(catalog.discounts, f.foodCategory), f.publicId),
      ...(hasEatingTiers(ofCategory(catalog.discounts, f.foodCategory), f.publicId) && {
        offByDays: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, Object.fromEntries(weeksList.map((w) => [w, savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, w, undefined, n)]))])),
      }),
    }));
  // Like the engine: every duration rule that applies is summed, then capped.
  const lengths: MathLength[] = [...new Map(catalog.durations.map((d) => [d.weeks, d])).values()]
    .sort((a, b) => a.weeks - b.weeks)
    .map((d) => ({
      weeks: d.weeks,
      off: Math.min(maxPct, ofCategory(catalog.discounts)
        .filter((x) => x.kind === "duration" && x.percent > 0 && (x.targetPublicId === d.publicId || (x.targetPublicId == null && (x.minWeeks ?? 0) <= d.weeks)))
        .reduce((sum, x) => sum + x.percent, 0)),
    }));

  const from = lowestRate(catalog);
  const weekdayFreq = frequencies.find((f) => f.days.length === 5 && MON_FRI.every((d) => f.days.includes(d)));
  // Built here: the public origin is the server's to know.
  const schemas = [breadcrumbJsonLd(origin, "Plans and pricing", "/pricing"), offers].flatMap((d) => (d ? [jsonLdScript(d)] : []));
  return {
    currency,
    schemas,
    from,
    trial,
    // Row ids stay here: the rows are keyed and linked by public id and key.
    plans: plans.map(({ id: _id, sizes, ...p }) => ({ ...p, sizes: sizes.map(({ id: _row, planId: _plan, ...m }) => m) })),
    sized: [...sized],
    images,
    weeksOff,
    mathPlans,
    lengths,
    frequencies,
    weekdayFreq,
    bounds,
    maxPct,
  };
}

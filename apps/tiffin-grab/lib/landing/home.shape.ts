import { hourOfDay } from "@/components/kit/date-formats";
import { BRAND_NAME } from "@/lib/brand";
import { listableMealSizes, type CatalogSnapshot } from "@/lib/catalog/types";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { formatDateOnly } from "@/lib/format/datetime";
import { businessJsonLd, jsonLdScript } from "@/lib/landing/business-jsonld";
import { deliveryIsFree, hourLabel, lowestRate, trialOffer } from "@/lib/landing/live-figures";
import type { PageText } from "@/lib/landing/meta";
import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import type { LandingPromos } from "@/lib/landing/promos.pure";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { foldPicks } from "@/lib/menu/customer-week";
import { ofCategory } from "@/lib/pricing/discounts";
import type { ReferralOffer } from "@/lib/referrals/offer.pure";
import { publicOrigin } from "@/lib/routing/apex";
import { addDaysIso } from "@foundry/commons/util/dates";

type Published = Parameters<typeof buildWeekBoard>[0];
type PickCounts = Parameters<typeof buildWeekBoard>[2];

/** The home page's meta text, from the Indian-category catalog. */
export function homeText(catalog: CatalogSnapshot): PageText {
  const free = deliveryIsFree(catalog) ? " free" : "";
  const pause = catalog.standingCutoffHour != null ? `Pause by ${hourLabel(catalog.standingCutoffHour)} the night before` : "Pause any day you're away";
  return {
    title: `Home-Style Tiffin Service in Toronto & GTA | ${BRAND_NAME}`,
    description: `Home-style veg and non-veg tiffins, cooked in small batches and delivered${free} across the GTA. Pick your size, days and weeks. ${pause}.`,
    path: "/",
  };
}

export function homeBusinessLdFrom(catalog: CatalogSnapshot, currency: string, s: { rating: number; total: number; attributionUrl?: string | null } | null): string {
  const rating = s ? { rating: s.rating, total: s.total, url: s.attributionUrl || undefined } : null;
  return jsonLdScript(businessJsonLd(catalog, publicOrigin(), { currency, rating }));
}

function weekRange(weekStart: string) {
  return `${formatDateOnly(weekStart, { mode: "short" })} to ${formatDateOnly(addDaysIso(weekStart, 6), { mode: "short" })}`;
}

export type HomeInputs = {
  pub: Published | null;
  catalog: CatalogSnapshot;
  timezone: string;
  currency: string;
  promos: LandingPromos;
  referral: ReferralOffer;
  trialSettings: Parameters<typeof trialOffer>[1];
  /** Pick counts for the published week, already folded; read only when a week is published. */
  picks: PickCounts | null;
};

export function shapeHome({ pub, catalog, timezone, currency, promos, referral, trialSettings, picks }: HomeInputs) {
  const plans = publicPlans(catalog.plans);
  const firstPlan = plans.find((p) => !isComingSoon(p.key));
  const sizes = listableMealSizes(catalog.mealSizes).filter((m) => m.planKey === firstPlan?.key).slice(0, 4);
  const sides = [...new Map(Object.values(catalog.addonsByCategory ?? {}).flat().map((a) => [a.name, a])).values()].slice(0, 6);
  const lengths = [...new Map(catalog.durations.map((d) => [d.weeks, d])).values()]
    .sort((a, b) => a.weeks - b.weeks)
    .map((d) => ({
      weeks: d.weeks,
      off: Math.max(0, ...ofCategory(catalog.discounts)
        .filter((x) => x.kind === "duration" && (x.targetPublicId === d.publicId || (x.targetPublicId == null && (x.minWeeks ?? 0) <= d.weeks)))
        .map((x) => x.percent)),
    }));
  // Same figure the Plans page shows as "from", and the one the meta tags quote.
  const fromRate = lowestRate(catalog);
  const cutoff = catalog.standingCutoffHour != null ? hourLabel(catalog.standingCutoffHour) : null;
  // The demos say "Changes until Mon 11:00 PM": the real cutoff, never a hard-coded hour.
  const cutoffTime = catalog.standingCutoffHour != null
    ? hourOfDay(catalog.standingCutoffHour).replace(/\./g, "").toUpperCase()
    : null;
  const board = pub && picks ? buildWeekBoard(pub, timezone, picks) : { days: [], rows: [], weekend: null };
  const todayDay = board.days.find((d) => d.today) ?? board.days[0] ?? null;
  // Rows with 2+ dishes are the day's choices; single-dish rows come with every tiffin.
  const todayRows = todayDay ? board.rows.filter((r) => (todayDay.dishes[r] ?? []).length > 0).map((r) => ({ row: r, dishes: todayDay.dishes[r]! })) : [];
  const today = todayDay && todayRows.length > 0
    ? { day: todayDay.label, isToday: todayDay.today, choices: todayRows.filter((x) => x.dishes.length > 1), fixed: todayRows.filter((x) => x.dishes.length === 1).map((x) => x.dishes[0]!) }
    : null;
  return {
    currency,
    offer: promos.sticker,
    offers: promos.sections,
    popup: promos.popup,
    today,
    referral: referral?.on ? referral : null,
    cutoff,
    cutoffTime,
    menu: pub && board.days.length > 0 ? { days: board.days, rows: board.rows, weekend: board.weekend, range: weekRange(pub.weekStart) } : null,
    bento: {
      plans: plans.map((p) => ({ key: p.key, name: p.name, description: p.description, soon: isComingSoon(p.key) })),
      sizes: sizes.map((m) => ({ id: m.publicId, name: m.name.replace(/\s+[—–]\s+/g, " · "), note: m.components.length > 0 ? m.components.join(" + ") : `${m.kcalMin} to ${m.kcalMax} kcal` })),
      sizePlanKey: firstPlan?.key ?? null,
      fromRate,
      trial: trialOffer(catalog, trialSettings),
      sides: sides.map((a) => ({ key: a.key, name: a.name, note: a.portion ?? null })),
      frequencies: catalog.frequencies.filter((f) => !f.mealStyle).map((f) => ({ id: f.publicId, name: f.name, days: f.weekdays ?? WEEK_DAYS.slice(0, f.daysPerWeek) })),
      lengths,
    },
  };
}

import { TEMPLATES } from "@/lib/catalog/templates";
import { listableMealSizes, type CatalogSnapshot } from "@/lib/catalog/types";
import type { FaqGroup } from "@/lib/landing/faq-list";
import type { HealthDish } from "@/lib/landing/health-dishes.pure";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { effectivePrice } from "@/lib/pricing";

type Published = Parameters<typeof buildWeekBoard>[0];
type PickCounts = Parameters<typeof buildWeekBoard>[2];

export function shapeHealthHome(dishes: HealthDish[], catalog: CatalogSnapshot, currency: string, faqGroups: FaqGroup[]) {
  const faqs = faqGroups.flatMap((g) => g.items);
  const rates = listableMealSizes(catalog.mealSizes)
    .filter((m) => !m.trial && catalog.plans.some((p) => p.key === m.planKey && TEMPLATES[p.planType].site === "healthgrab"))
    .map((m) => effectivePrice(m.basePrice, m));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;
  return { dishes, currency, perMeal, faqs };
}

export function shapeHealthMenu(pub: Published | null, picks: PickCounts | null, timezone: string, dishes: HealthDish[]) {
  const { days, rows } = pub && picks ? buildWeekBoard(pub, timezone, picks) : { days: [], rows: [] };
  const tiers = days.map((d) => ({ key: d.key, label: d.label, short: d.short, date: d.date, today: d.today, popular: d.popular ?? [], tiers: rows.filter((r) => (d.dishes[r]?.length ?? 0) > 0).map((r) => ({ row: r, dishes: d.dishes[r]! })) }));
  return { weekStart: pub?.weekStart ?? null, days: tiers, dishes, meals: pub?.ordering === "quantity" };
}

export function shapeHealthPricing(catalog: CatalogSnapshot, currency: string) {
  const sizes = listableMealSizes(catalog.mealSizes);
  // The snapshot holds active plans of active categories; the Health site shows those on the Health template.
  const plans = catalog.plans
    .filter((p) => TEMPLATES[p.planType].site === "healthgrab")
    .map((p) => ({ ...p, sizes: sizes.filter((m) => m.planKey === p.key && !m.trial).sort((a, b) => effectivePrice(a.basePrice, a) - effectivePrice(b.basePrice, b)) }))
    .filter((p) => p.sizes.length > 0);
  const rates = plans.flatMap((p) => p.sizes.map((m) => effectivePrice(m.basePrice, m)));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;
  return {
    currency,
    perMeal,
    plans: plans.map(({ key, name, description, sizes }) => ({ key, name, description, sizes: sizes.map(({ id: _id, planId: _planId, ...m }) => m) })),
  };
}

import type { CrmDb } from "../../db/client";
import { createCatalogService } from "../catalog/service";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { createOrderService } from "../orders/service";
import { DURATIONS, PORTION_OF } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import { allMeals, type Offer } from "./choices";
import type { QuoteInput } from "./schemas";

export type Quote = { pricePerDayAed: number; discountAed: number; discountLabel: string | null; totalAed: number; vatBps: number };

/** What the public stepper can sell: the same sizes, frequencies and lengths the New order form offers. */
export async function publicOffer(db: CrmDb, org: string, now: () => number = Date.now): Promise<Offer> {
  const catalog = createCatalogService(db, org);
  const [sellable, catalogue, planRows, options, rules] = await Promise.all([
    createOrderService(db, org, now).mealSizes(),
    catalog.mealSizes(),
    catalog.staffPlans(),
    createDeliveryOptionsService(db, org).list(),
    createSettingsService(db, org, now).rules(),
  ]);
  // All meals shows the plan's own target kcal (Plans in the catalogue); fewer shows what their recipes add up to.
  const items = new Map(catalogue.map((m) => [m.id, m.items]));
  const target = new Map(planRows.map((p) => [p.key, Object.fromEntries(p.sizes.map((s) => [s.key, s.kcal]))]));
  const sizes = sellable.map((s) => {
    const own = items.get(s.id) ?? [];
    const kcal = Object.fromEntries(
      Object.keys(s.prices).map((key) => {
        const picked = key.split(",");
        const chosen = own.filter((i) => picked.includes(i.time));
        const sum = (end: 0 | 1) => chosen.reduce((t, i) => t + i.kcal[end], 0);
        const full = key === allMeals(s) ? target.get(s.planKey)?.[PORTION_OF[s.tier]] : undefined;
        return [key, (full ? [full, full] : [sum(0), sum(1)]) as [number, number]];
      }),
    );
    return { ...s, kcal };
  });
  const plans = planRows.filter((p) => p.active).map((p) => ({ key: p.key, image: p.image }));
  const active = options.durations.filter((d) => d.active);
  const durations = active.map((d) => d.days);
  const durationLabels = Object.fromEntries(active.flatMap((d) => (d.label ? [[d.days, d.label]] : [])));
  return {
    sizes,
    plans,
    frequencies: options.frequencies.filter((f) => f.active).map(({ id, name, weekdays }) => ({ id, name, weekdays })),
    durations: durations.length ? durations : DURATIONS.map((d) => d.days),
    durationLabels,
    rules,
    now: now(),
  };
}

export async function publicQuote(db: CrmDb, org: string, input: QuoteInput, now: () => number = Date.now): Promise<Quote | null> {
  const { frequencies } = await createDeliveryOptionsService(db, org).list();
  const onSale = frequencies.filter((f) => f.active);
  const frequency = onSale.find((f) => f.id === input.freq);
  // The same rule as orders.create, so a price is never shown for what cannot be ordered.
  if ((onSale.length || input.freq) && !frequency) return null;
  const price = await createOrderService(db, org, now).quote(input.mealSizeId, input.days, frequency?.id, input.meals);
  if (!price) return null;
  return { pricePerDayAed: price.pricePerDay / 100, discountAed: price.discount / 100, discountLabel: price.discountLabel, totalAed: price.total / 100, vatBps: await createSettingsService(db, org, now).vatBps() };
}

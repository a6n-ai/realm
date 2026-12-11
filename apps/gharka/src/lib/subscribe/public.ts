import type { CrmDb } from "../../db/client";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { createOrderService } from "../orders/service";
import { DURATIONS } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import type { Offer } from "./choices";
import type { QuoteInput } from "./schemas";

export type Quote = { pricePerDayAed: number; discountAed: number; discountLabel: string | null; totalAed: number };

/** What the public stepper can sell: the same sizes, frequencies and lengths the New order form offers. */
export async function publicOffer(db: CrmDb, org: string, now: () => number = Date.now): Promise<Offer> {
  const [sizes, options, rules] = await Promise.all([
    createOrderService(db, org, now).mealSizes(),
    createDeliveryOptionsService(db, org).list(),
    createSettingsService(db, org, now).rules(),
  ]);
  const durations = options.durations.filter((d) => d.active).map((d) => d.days);
  return {
    sizes,
    frequencies: options.frequencies.filter((f) => f.active).map(({ id, name, weekdays }) => ({ id, name, weekdays })),
    durations: durations.length ? durations : DURATIONS.map((d) => d.days),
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
  const price = await createOrderService(db, org, now).quote(input.mealSizeId, input.days, frequency?.id);
  if (!price) return null;
  return { pricePerDayAed: price.pricePerDay / 100, discountAed: price.discount / 100, discountLabel: price.discountLabel, totalAed: price.total / 100 };
}

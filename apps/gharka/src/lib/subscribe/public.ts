import type { CrmDb } from "../../db/client";
import { createCatalogService } from "../catalog/service";
import { createCoinService } from "../coins/service";
import { createOrderPeriodsService } from "../delivery-options/service";
import { defaultPick, resolvePick } from "../order-periods/period";
import { deliveryDates } from "../orders/schedule";
import { createOrderService } from "../orders/service";
import { startWindow, toIso } from "../plan-builder";
import { orderRules } from "../rules";
import { createSettingsService } from "../settings/service";
import type { Offer } from "./choices";
import type { PeriodPricesInput, QuoteInput } from "./schemas";

const earnFields = ({ coins, aed }: { coins: number; aed: number }) => ({ earnCoins: coins, earnAed: aed });

export type Quote = { pricePerDayAed: number; discountAed: number; discountLabel: string | null; discountPct: number; totalAed: number; vatBps: number;
  /** Coins this total earns once paid (none are spent in a quote); 0 while earning is off. */
  earnCoins: number;
  earnAed: number };

/** What the public stepper can sell: the same sizes and order periods the New order form offers. */
export async function publicOffer(db: CrmDb, org: string, now: () => number = Date.now): Promise<Offer> {
  const catalog = createCatalogService(db, org);
  const [sellable, catalogue, planRows, periods, rules] = await Promise.all([
    createOrderService(db, org, now).mealSizes(),
    catalog.mealSizes(),
    catalog.staffPlans(),
    createOrderPeriodsService(db, org).list(),
    createSettingsService(db, org, now).rules(),
  ]);
  // Calories are what the picked meals' recipes add up to; a size with no recipes adds up to 0 and shows nothing.
  const items = new Map(catalogue.map((m) => [m.id, m.items]));
  const sizes = sellable.map((s) => {
    const own = items.get(s.id) ?? [];
    const kcal = Object.fromEntries(
      Object.keys(s.prices).map((key) => {
        const picked = key.split(",");
        const chosen = own.flatMap((i) => i.times.filter((time) => picked.includes(time)).map(() => i));
        const sum = (end: 0 | 1) => chosen.reduce((t, i) => t + i.kcal[end], 0);
        return [key, [sum(0), sum(1)] as [number, number]];
      }),
    );
    return { ...s, kcal };
  });
  const plans = planRows.filter((p) => p.active).map((p) => ({ key: p.key, image: p.image, tagLabel: p.tagLabel, tagColor: p.tagColor }));
  return {
    sizes,
    plans,
    periods: periods.filter((p) => p.active),
    rules,
    now: now(),
  };
}

export async function publicQuote(db: CrmDb, org: string, input: QuoteInput, now: () => number = Date.now): Promise<Quote | null> {
  const { mealSizeId, meals, ...pick } = input;
  // The order service resolves the pick as `create` does, so a price is never shown for what cannot be ordered.
  const price = await createOrderService(db, org, now).quote(mealSizeId, pick, meals);
  if (!price) return null;
  const vatBps = await createSettingsService(db, org, now).vatBps();
  return { pricePerDayAed: price.pricePerDay / 100, discountAed: price.discount / 100, discountLabel: price.discountLabel, discountPct: price.discountPct, totalAed: price.total / 100, vatBps, ...earnFields(await createCoinService(db, org, now).earnOn(price.total, vatBps)) };
}

export type PeriodPrice = { perDayAed: number; savePct: number };

/** AED per delivery day and saving of each period on sale, once each, on the day set a tap on its card would pick. */
export async function publicPeriodPrices(db: CrmDb, org: string, { set, ...size }: PeriodPricesInput, now: () => number = Date.now): Promise<Record<string, PeriodPrice | null>> {
  const [all, rules] = await Promise.all([createOrderPeriodsService(db, org).list(), createSettingsService(db, org, now).rules()]);
  const periods = all.filter((p) => p.active && p.daySets.length > 0);
  const picks = periods.map((p) => {
    const pick = defaultPick([p], { period: p.id, set })!;
    if (p.unit !== "custom") return pick;
    // Custom dates have no length of their own: the card is priced at the fewest days, from the first open one.
    const own = orderRules(rules, pick.set.split(","));
    const start = toIso(startWindow(new Date(now()), own).earliest);
    return { ...pick, start, end: deliveryDates(start, Math.max(1, p.days), own).at(-1) };
  });
  const totals = await createOrderService(db, org, now).prices(picks.map((pick) => ({ ...size, ...pick })));
  return Object.fromEntries(periods.map((p, i) => {
    const sold = resolvePick(periods, picks[i], rules);
    const price = totals[i];
    // A custom card is priced on stand-in dates, so it promises no saving until the customer picks theirs.
    return [p.id, sold && price ? { perDayAed: Math.round((price.totalAed / sold.days) * 100) / 100, savePct: p.unit === "custom" ? 0 : price.savePct } : null];
  }));
}

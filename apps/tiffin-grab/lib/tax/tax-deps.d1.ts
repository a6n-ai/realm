import { createLogger } from "@foundry/commons/logger";
import { calculateTax, type TaxAddress, type TaxQuote } from "@foundry/payments/stripe";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import type { TaxDeps } from "./checkout-taxes-core";

const log = createLogger("checkout-taxes");

export type TaxRuntime = { stripe: Parameters<typeof calculateTax>[0]; cfg: { tax: { enabled: boolean; taxCode?: string | null } } };
export type TaxQuoteCache = { get(key: string): Promise<TaxQuote | null>; set(key: string, quote: TaxQuote): Promise<void> };

/**
 * The tax rule's two inputs on D1: the province lines from the app row, and a Stripe Tax quote. The Stripe client and its config come
 * from the caller (null when Stripe is not usable), so this stays free of secrets. Any failure is a null quote and the caller falls back
 * to the province lines, so tax never blocks a checkout.
 */
export function taxDepsD1(db: Db, o: { runtime(): Promise<TaxRuntime | null>; cache?: TaxQuoteCache; calculate?: typeof calculateTax; now?(): number }): TaxDeps {
  const calculate = o.calculate ?? calculateTax;
  return {
    async provinceTaxes() {
      const [row] = await db.select({ v: s.app.provinceTaxes }).from(s.app).limit(1);
      return row?.v ?? {};
    },
    async stripeTax(i: { taxableCents: number; reference: string; address: TaxAddress }, opts: { cache?: boolean } = {}) {
      if (i.taxableCents <= 0 || !i.address.postalCode || !i.address.line1) return null;
      const rt = await o.runtime();
      if (!rt || !rt.cfg.tax.enabled || !rt.cfg.tax.taxCode) return null;
      const key = `${rt.cfg.tax.taxCode}|${i.taxableCents}|${i.address.postalCode}|${i.address.province ?? ""}|${i.address.line1}`;
      if (opts.cache && o.cache) {
        const hit = await o.cache.get(key);
        if (hit && (hit.expiresAt ?? Infinity) > (o.now?.() ?? Date.now()) + 5 * 60_000) return hit;
      }
      try {
        const q = await calculate(rt.stripe, { amountCents: i.taxableCents, currency: (await getAppSettingsD1(db, o.now?.())).currency, taxCode: rt.cfg.tax.taxCode, reference: i.reference, address: i.address });
        if (opts.cache && o.cache) await o.cache.set(key, q);
        return q;
      } catch (e) {
        log.warn({ code: (e as { code?: string }).code, message: (e as Error).message }, "stripe tax failed; using fallback rates");
        return null;
      }
    },
  };
}

import type { TaxLine } from "@foundry/payments";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getProvinceTaxes } from "@/lib/tax/province-taxes";
import { calculateTax, type TaxAddress, type TaxQuote } from "@foundry/payments/stripe";
import { createLogger } from "@foundry/commons/logger";
import { sharedCache } from "@/lib/cache";
import type { PricingCatalog, PricingLine, PricingResult, PricingSelections } from "@/lib/pricing/types";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import type { Province } from "./canada";
import { priceWithTaxUsing, resolveCheckoutTaxesWith, type TaxMeta } from "./checkout-taxes-core";

export { taxLinesFromQuote, type TaxMeta } from "./checkout-taxes-core";

const log = createLogger("checkout-taxes");

export const resolveCheckoutTaxes = (args: { postalCode?: string | null; province?: string | null; methodTaxes: TaxLine[] }) =>
  resolveCheckoutTaxesWith({ provinceTaxes: getProvinceTaxes }, args);

// Preview reprices on every wizard change; cache identical (base, address) quotes briefly
// so typing doesn't fire a Stripe call per keystroke. createOrder bypasses it (fresh calc).
let quoteCache: ReturnType<typeof sharedCache> | undefined;
const quotes = () => (quoteCache ??= sharedCache("stripe-tax-quotes", 10 * 60_000));

/** Stripe Tax quote, or null when Stripe Tax is off/unavailable/failing (caller falls back). */
export async function stripeTaxFor(
  i: { taxableCents: number; reference: string; address: TaxAddress },
  opts: { cache?: boolean } = {},
): Promise<TaxQuote | null> {
  if (i.taxableCents <= 0 || !i.address.postalCode || !i.address.line1) return null;
  const rt = await stripeRuntime();
  if (!rt || !rt.cfg.tax.enabled || !rt.cfg.tax.taxCode) return null;
  const key = `${rt.cfg.tax.taxCode}|${i.taxableCents}|${i.address.postalCode}|${i.address.province ?? ""}|${i.address.line1}`;
  if (opts.cache) {
    const hit = (await quotes().get<TaxQuote>(key))?.value;
    if (hit && (hit.expiresAt ?? Infinity) > Date.now() + 5 * 60_000) return hit;
  }
  try {
    const q = await calculateTax(rt.stripe, { amountCents: i.taxableCents, currency: (await getAppSettings()).currency, taxCode: rt.cfg.tax.taxCode, reference: i.reference, address: i.address });
    if (opts.cache) await quotes().set(key, q);
    return q;
  } catch (e) {
    log.warn({ code: (e as { code?: string }).code, message: (e as Error).message }, "stripe tax failed; using fallback rates");
    return null;
  }
}

/** The Postgres-side wiring of the one pricing+tax entry point; the rule itself is in checkout-taxes-core. */
export function priceWithTax(args: {
  selections: PricingSelections;
  catalog: PricingCatalog;
  adjustments?: PricingLine[];
  address: { line1?: string | null; city?: string | null; postalCode?: string | null; province?: string | null };
  methodTaxes: TaxLine[];
  reference: string;
  cache?: boolean;
}): Promise<{ pricing: PricingResult; taxProvince: Province | null; tax: TaxMeta }> {
  return priceWithTaxUsing({ provinceTaxes: getProvinceTaxes, stripeTax: stripeTaxFor }, args);
}

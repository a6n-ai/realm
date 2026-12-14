import type { TaxLine } from "@foundry/payments";
import type { TaxAddress, TaxQuote } from "@foundry/payments/stripe";
import { priceSubscription } from "@/lib/pricing/engine";
import type { PricingCatalog, PricingLine, PricingResult, PricingSelections } from "@/lib/pricing/types";
import { toCents } from "@/lib/money";
import { resolveProvince, resolveTaxLines, type Province } from "./canada";

export type TaxMeta = { source: "stripe" | "fallback"; calculationId: string | null; expiresAt: number | null };

/** What tax needs from settings and Stripe; each database supplies its own, so the rule below is written once. */
export interface TaxDeps {
  provinceTaxes(): Promise<Record<string, { name: string; ratePct: number }[]>>;
  stripeTax(i: { taxableCents: number; reference: string; address: TaxAddress }, opts: { cache?: boolean }): Promise<TaxQuote | null>;
}

/**
 * The one answer to "which tax lines apply", shared by preview, createOrder and renewal requote so the total shown is
 * the total charged.
 * A resolved province uses its lines (with admin overrides) even when an admin zeroed them all; the method's taxes
 * apply only when no province resolves. Never both.
 */
export async function resolveCheckoutTaxesWith(deps: Pick<TaxDeps, "provinceTaxes">, args: {
  postalCode?: string | null;
  province?: string | null;
  methodTaxes: TaxLine[];
}): Promise<{ taxes: TaxLine[]; province: Province | null }> {
  const province = resolveProvince(args);
  if (!province) return { taxes: args.methodTaxes, province: null };
  const overrides = await deps.provinceTaxes();
  return { taxes: resolveTaxLines(args, overrides as Partial<Record<Province, TaxLine[]>>), province };
}

/** Stripe Tax's own line amounts as order tax lines (cents to dollars). */
export const taxLinesFromQuote = (quote: TaxQuote) =>
  quote.lines.map((l) => ({ name: l.label, ratePct: l.ratePct, amount: l.amountCents / 100 }));

/**
 * The one pricing+tax entry point (preview, createOrder, renewal requote, admin inquiry orders).
 * Stripe Tax when enabled; on any failure the province/method lines, so checkout is never blocked.
 */
export async function priceWithTaxUsing(deps: TaxDeps, args: {
  selections: PricingSelections;
  catalog: PricingCatalog;
  adjustments?: PricingLine[];
  address: { line1?: string | null; city?: string | null; postalCode?: string | null; province?: string | null };
  methodTaxes: TaxLine[];
  reference: string;
  cache?: boolean;
}): Promise<{ pricing: PricingResult; taxProvince: Province | null; tax: TaxMeta }> {
  const adjustments = args.adjustments ?? [];
  const { taxes: fallbackTaxes, province } = await resolveCheckoutTaxesWith(deps, { postalCode: args.address.postalCode, province: args.address.province, methodTaxes: args.methodTaxes });

  // ponytail: tax waivers are ignored on the Stripe Tax path; wire them into the taxable base if one is ever configured.
  const preTax = priceSubscription(args.selections, args.catalog, adjustments, []);
  const quote = await deps.stripeTax({
    taxableCents: toCents(preTax.total),
    reference: args.reference,
    address: { line1: args.address.line1 ?? "", city: args.address.city, postalCode: args.address.postalCode ?? "", province: args.address.province ?? province },
  }, { cache: args.cache });

  if (quote) {
    const taxLines = taxLinesFromQuote(quote);
    return {
      pricing: { ...preTax, taxLines, taxTotal: quote.taxCents / 100, total: quote.totalCents / 100 },
      taxProvince: province,
      tax: { source: "stripe", calculationId: quote.calculationId, expiresAt: quote.expiresAt },
    };
  }
  return {
    pricing: priceSubscription(args.selections, args.catalog, adjustments, fallbackTaxes),
    taxProvince: province,
    tax: { source: "fallback", calculationId: null, expiresAt: null },
  };
}

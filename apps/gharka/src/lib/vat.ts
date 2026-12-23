import { formatAed } from "./plan-builder";

/** The VAT already inside a price, in fils. UAE consumer prices include it, so no total changes. bps is percent x100. */
export const vatInside = (totalFils: number, bps: number) => Math.round((totalFils * bps) / (10_000 + bps));

export const vatText = (totalAed: number, bps: number) =>
  bps > 0 ? `Includes ${bps / 100}% VAT (${formatAed(vatInside(Math.round(totalAed * 100), bps) / 100)})` : null;

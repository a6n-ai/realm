import type { TaxLine } from "@foundry/payments";

/**
 * Sales tax follows the DELIVERY province, not the payment method, so this resolves the province's lines for the
 * TaxLine[] path priceSubscription takes.
 * RATES ARE DEFAULTS, NOT TAX ADVICE. An accountant must confirm whether prepared tiffin meals are taxable (basic
 * groceries are zero-rated; Ontario rebates
 * the provincial part on prepared food up to $4) and whether BC PST, MB RST and SK PST should be 0 (each exempts most
 * food). Rates are admin-editable.
 */

export const PROVINCES = [
  "AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT",
] as const;

export type Province = (typeof PROVINCES)[number];

export const PROVINCE_LABEL: Record<Province, string> = {
  AB: "Alberta",
  BC: "British Columbia",
  MB: "Manitoba",
  NB: "New Brunswick",
  NL: "Newfoundland and Labrador",
  NS: "Nova Scotia",
  NT: "Northwest Territories",
  NU: "Nunavut",
  ON: "Ontario",
  PE: "Prince Edward Island",
  QC: "Quebec",
  SK: "Saskatchewan",
  YT: "Yukon",
};

/** Standard combined rates, seeded as editable defaults. Nova Scotia's HST dropped from 15% to 14% on 2025-04-01. */
export const DEFAULT_PROVINCE_TAXES: Record<Province, TaxLine[]> = {
  AB: [{ name: "GST", ratePct: 5 }],
  BC: [{ name: "GST", ratePct: 5 }, { name: "PST", ratePct: 7 }],
  MB: [{ name: "GST", ratePct: 5 }, { name: "RST", ratePct: 7 }],
  NB: [{ name: "HST", ratePct: 15 }],
  NL: [{ name: "HST", ratePct: 15 }],
  NS: [{ name: "HST", ratePct: 14 }],
  NT: [{ name: "GST", ratePct: 5 }],
  NU: [{ name: "GST", ratePct: 5 }],
  ON: [{ name: "HST", ratePct: 13 }],
  PE: [{ name: "HST", ratePct: 15 }],
  QC: [{ name: "GST", ratePct: 5 }, { name: "QST", ratePct: 9.975 }],
  SK: [{ name: "GST", ratePct: 5 }, { name: "PST", ratePct: 6 }],
  YT: [{ name: "GST", ratePct: 5 }],
};

/** First letter of a postal code -> province. X is both NT and NU (identical 5% GST), so NT stands for both. */
const POSTAL_PREFIX: Record<string, Province> = {
  A: "NL", B: "NS", C: "PE", E: "NB",
  G: "QC", H: "QC", J: "QC",
  K: "ON", L: "ON", M: "ON", N: "ON", P: "ON",
  R: "MB", S: "SK", T: "AB", V: "BC",
  X: "NT", Y: "YT",
};

function isProvince(value: string): value is Province {
  return (PROVINCES as readonly string[]).includes(value);
}

export function normalizeProvince(raw: string | null | undefined): Province | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (isProvince(upper)) return upper;
  const byName = (Object.entries(PROVINCE_LABEL) as [Province, string][]).find(
    ([, label]) => label.toLowerCase() === trimmed.toLowerCase(),
  );
  return byName?.[0] ?? null;
}

export function provinceFromPostalCode(postalCode: string | null | undefined): Province | null {
  if (!postalCode) return null;
  const first = postalCode.trim().charAt(0).toUpperCase();
  return POSTAL_PREFIX[first] ?? null;
}

export function resolveProvince(input: {
  province?: string | null;
  postalCode?: string | null;
}): Province | null {
  return normalizeProvince(input.province) ?? provinceFromPostalCode(input.postalCode);
}

/**
 * An unresolvable province returns []: a guessed rate would remit someone's money to the wrong jurisdiction, which is
 * worse than charging none.
 */
export function resolveTaxLines(
  input: { province?: string | null; postalCode?: string | null },
  overrides?: Partial<Record<Province, TaxLine[]>>,
): TaxLine[] {
  const province = resolveProvince(input);
  if (!province) return [];
  const lines = overrides?.[province] ?? DEFAULT_PROVINCE_TAXES[province];
  // Drop zero-rate lines so the receipt doesn't print "PST 0% — $0.00".
  return lines.filter((l) => l.ratePct > 0);
}

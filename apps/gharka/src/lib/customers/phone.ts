/** Where a number written without a country code is from. Settings > General shows it. */
export const PHONE_COUNTRY = { iso: "AE", dial: "971", label: "United Arab Emirates (+971)" } as const;

/**
 * The one stored form of a phone number, so "050 123 4567" and "+971 50 123 4567"
 * are the same customer (customers_org_phone_uq). Returns null for something that is not a phone.
 */
export function normalizePhone(raw: string): string | null {
  const { dial } = PHONE_COUNTRY;
  let s = raw.replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  else if (/^0\d{8,9}$/.test(s)) s = `+${dial}${s.slice(1)}`;
  else if (/^971\d{8,9}$/.test(s)) s = `+${s}`;
  else if (/^5\d{8}$/.test(s)) s = `+${dial}${s}`;
  s = s.replace(`+${dial}0`, `+${dial}`);
  return /^\+?\d{7,15}$/.test(s) ? s : null;
}

/** A search term, minus the local or country prefix when it is a number, so it matches the stored form. */
export const phoneNeedle = (q: string) => (/^[+\d\s\-().]+$/.test(q) ? q.replace(/[\s\-().]/g, "").replace(/^(\+|00|0)/, "") || q : q);

/** A wa.me chat with the number. A local "05..." is taken as UAE. */
export const whatsAppUrl = (phone: string) => `https://wa.me/${phone.replace(/^(\+|00)/, "").replace(/^0/, PHONE_COUNTRY.dial)}`;

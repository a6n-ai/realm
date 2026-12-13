/**
 * The one stored form of a phone number, so "050 123 4567" and "+971 50 123 4567"
 * are the same customer (customers_org_phone_uq). Returns null for something that is not a phone.
 *
 * TODO(owner): the UAE rule. Today it only strips spaces, dashes and brackets.
 */
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s\-().]/g, "");
  return /^\+?\d{7,15}$/.test(s) ? s : null;
}

/** A wa.me chat with the number. A local "05..." is taken as UAE. */
export const whatsAppUrl = (phone: string) => `https://wa.me/${phone.replace(/^(\+|00)/, "").replace(/^0/, "971")}`;

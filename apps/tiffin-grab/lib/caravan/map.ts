import type { DeliveryInput } from "@caravan/sdk";

export type CaravanRow = {
  deliveryPublicId: string;
  orderPublicId: string;
  date: string;
  category: string;
  name: string;
  phone: string | null;
  email: string | null;
  addressLine: string;
  addressUnit: string | null;
  city: string;
  postalCode: string;
  notes: string;
  dropOff: string | null;
  units: number;
};

// Caravan's notes limit; a longer one is refused, which would drop the whole stop.
const MAX_NOTES = 2000;

/** Canadian/US numbers get +1; a number already written with "+" keeps its country code. Anything else is dropped rather than guessed. */
export function toE164(phone: string | null): string | null {
  const text = phone?.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) return digits.length >= 8 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function toDeliveryInput(row: CaravanRow, revision: number): DeliveryInput {
  const notes = [row.notes, row.dropOff ? `Drop-off: ${row.dropOff}` : ""].filter(Boolean).join("\n");
  return {
    externalId: row.deliveryPublicId,
    orderRef: row.orderPublicId,
    date: row.date,
    revision,
    brand: row.category,
    name: row.name,
    phone: toE164(row.phone),
    email: row.email?.trim() || null,
    address: {
      line: row.addressLine,
      unit: row.addressUnit?.trim() || null,
      city: row.city,
      region: null,
      postalCode: row.postalCode,
      country: "CA",
    },
    point: null,
    notes: notes.slice(0, MAX_NOTES),
    load: row.units,
    messages: true,
  };
}

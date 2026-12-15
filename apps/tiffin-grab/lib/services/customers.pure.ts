import { formatAddressLine } from "@/lib/catalog/address-line";
import { displayName } from "@/lib/inquiries/display";

export type AddressAudit = {
  operation: string;
  changes: unknown;
  label: string;
  actor: string | null;
  byCustomer: boolean;
};

/** One line for an address-book change in the staff timeline. Customers never see this. */
export function addressEventLabel(e: AddressAudit): string {
  const c = (e.changes ?? {}) as { label?: string; addressLine?: string; addressUnit?: string | null; city?: string; postalCode?: string; isDefault?: boolean };
  const where = formatAddressLine(c);
  const name = c.label ?? e.label;
  const what =
    e.operation === "create" ? `Address added: "${name}" ${where}`
    : e.operation === "delete" ? `Address removed: "${e.label}"`
    : c.isDefault && !c.addressLine ? `"${e.label}" made the default address`
    : `Address "${name}" changed to ${where}`;
  return `${what} · by ${e.byCustomer ? "customer" : e.actor ?? "system"}`;
}

export type CustomerInquiryTimelineRow = {
  publicId: string;
  fullName: string | null;
  phone: string | null;
  stage: string;
  createdAt: number;
};

export function inquiryTimeline(rows: readonly CustomerInquiryTimelineRow[]) {
  return rows.map((i) => ({ id: `inquiry:${i.publicId}`, kind: "inquiry" as const, label: `Inquiry from ${displayName(i)} (${i.stage})`, at: i.createdAt }));
}

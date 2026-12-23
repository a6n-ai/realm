import { formatEpoch } from "@/lib/format/datetime";
import type { CustomerRow } from "@/lib/services/customers.service.types";

export const CUSTOMER_EXPORT_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "account", label: "Account" },
  { key: "orders", label: "Orders" },
  { key: "totalPaid", label: "Total paid", finance: true },
  { key: "freeTiffins", label: "Free tiffins" },
  { key: "cancelledOrders", label: "Cancelled orders" },
  { key: "latestOrder", label: "Latest order" },
  { key: "latestStatus", label: "Latest order status" },
  { key: "lastDelivered", label: "Last delivered" },
] as const;

export type CustomerExportColumnKey = (typeof CUSTOMER_EXPORT_COLUMNS)[number]["key"];

/** Columns the viewer may pick. Total paid is finance data: never offered or written without finance:read. */
export function customerExportColumnsFor(canFinance: boolean) {
  return CUSTOMER_EXPORT_COLUMNS.filter((c) => canFinance || !("finance" in c));
}

/** `?columns=a,b` → allowed keys in catalog order; empty or unknown falls back to every allowed column. */
export function parseCustomerExportColumns(raw: string | null | undefined, canFinance: boolean): CustomerExportColumnKey[] {
  const allowed = customerExportColumnsFor(canFinance).map((c) => c.key);
  const picked = new Set((raw ?? "").split(",").map((k) => k.trim()));
  const chosen = allowed.filter((k) => picked.has(k));
  return chosen.length > 0 ? chosen : allowed;
}

export function customerExportRows(
  items: CustomerRow[],
  opts: { canFinance: boolean; timezone: string; columns?: readonly CustomerExportColumnKey[] },
) {
  const keys = (opts.columns ?? parseCustomerExportColumns(null, opts.canFinance)).filter(
    (k) => opts.canFinance || k !== "totalPaid",
  );
  const defs = keys.map((k) => CUSTOMER_EXPORT_COLUMNS.find((c) => c.key === k)!);
  const records = items.map((c) => {
    const all: Record<CustomerExportColumnKey, unknown> = {
      name: c.name ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      account: c.joined ? "Joined" : "Not joined",
      orders: c.orderCount,
      totalPaid: opts.canFinance ? Number(c.totalPaid) : undefined,
      freeTiffins: c.freeTiffins,
      cancelledOrders: c.cancelledOrders,
      latestOrder: c.latestOrderAt ? formatEpoch(c.latestOrderAt, { mode: "date", timeZone: opts.timezone }) : "",
      latestStatus: c.latestStatus ?? "",
      lastDelivered: c.lastDelivered ?? "",
    };
    return Object.fromEntries(defs.map((d) => [d.label, all[d.key]]));
  });
  return { headers: defs.map((d) => d.label), records };
}

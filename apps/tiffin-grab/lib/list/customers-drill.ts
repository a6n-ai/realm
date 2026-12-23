/** Counts and the list share one definition of "has orders": non-cancelled order rows (listCustomersPage customerType). */

import { setDateParams, type WithUrlDates } from "@/lib/dates/range-params";

export type CustomerTypeFilter = "none" | "ordered" | "new" | "repeat";

export function customersListHref(
  sp: { from?: string; to?: string } & WithUrlDates,
  opts: { customerType?: CustomerTypeFilter; from?: string; to?: string; dateQs?: string } = {},
): string {
  const qs = new URLSearchParams();
  setDateParams(qs, opts.from || opts.to || opts.dateQs != null ? opts : sp);
  if (opts.customerType) qs.set("customerType", opts.customerType);
  const s = qs.toString();
  return s ? `/dashboard/customers?${s}` : "/dashboard/customers";
}

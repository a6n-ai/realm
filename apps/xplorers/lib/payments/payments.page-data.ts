import { and as cAnd, eq as cEq } from "@foundry/commons/model/condition";
import { parseFilterState } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { LEDGER_DIRECTIONS, LEDGER_ENTRY_TYPES } from "@/db/d1/schema";
import { formatAppWhen } from "@/lib/app-clock";
import type { ListSearch, PlainFacet } from "@/lib/list-search";
import { getAppClock } from "@/lib/services/app-settings.service";
import { ledgerService } from "@/lib/services/ledger.service";
import { paymentsService } from "@/lib/services/payments.service";
import { ALL_PAYMENTS_SPEC, PAYMENT_SORT_COLUMNS, PENDING_PAYMENTS_SPEC } from "@/app/(dashboard)/dashboard/payments/payment-facets";

const LEDGER_SORT_COLUMNS = ["time", "amount"] as const;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const LEDGER_FACETS: PlainFacet[] = [
  { kind: "pills", field: "type", label: "Type", options: LEDGER_ENTRY_TYPES.map((t) => ({ value: t, label: capitalize(t) })) },
  { kind: "pills", field: "direction", label: "Direction", options: LEDGER_DIRECTIONS.map((d) => ({ value: d, label: d === "credit" ? "In" : "Out" })) },
  { kind: "dateRange", field: "createdAt", label: "Date" },
  { kind: "search", fields: ["name", "email"] },
];

/** "all" is the All payments tab (with its stat cards); "requests" pins the Pending tab to one status. */
export async function paymentsPageData(kind: "all" | "requests", sp: ListSearch) {
  const spec = kind === "all" ? ALL_PAYMENTS_SPEC : PENDING_PAYMENTS_SPEC;
  const sort = parseSort(sp, PAYMENT_SORT_COLUMNS, { column: "time", dir: "desc" });
  const { condition, page } = parseFilterState(spec, sp);
  const pending = cEq("status", "pending_verification");
  const pinned = kind === "requests" ? (condition ? cAnd(pending, condition) : pending) : condition;
  const [{ timezone, currency }, result, stats] = await Promise.all([
    getAppClock(),
    paymentsService.listPage(pinned, page, sort),
    kind === "all" ? paymentsService.paymentStats() : null,
  ]);
  const rows = result.items.map((r) => ({
    publicId: r.publicId,
    status: r.status,
    method: r.method,
    amount: r.amount,
    currency: r.currency,
    reference: r.reference,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
    customerPublicId: r.customerPublicId,
    bookingPublicId: r.bookingPublicId,
    occurrencePublicId: r.occurrencePublicId,
    whenLabel: formatAppWhen(r.createdAt, timezone),
  }));
  return {
    rows,
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    spec,
    currency,
    stats: stats && { paidTotal: stats.paidTotal, pending: stats.pending, rejected: stats.rejected, thisWeek: stats.thisWeek },
  };
}

export async function ledgerPageData(sp: ListSearch) {
  const sort = parseSort(sp, LEDGER_SORT_COLUMNS, { column: "time", dir: "desc" });
  const { condition, page } = parseFilterState(LEDGER_FACETS, sp);
  const [{ timezone, currency }, result, totals] = await Promise.all([
    getAppClock(),
    ledgerService.listPage(condition, page, sort),
    ledgerService.totals(condition),
  ]);
  const rows = result.items.map((r) => ({
    publicId: r.publicId,
    direction: r.direction,
    type: r.type,
    amount: r.amount,
    currency: r.currency,
    memo: r.memo,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
    customerPublicId: r.customerPublicId,
    whenLabel: formatAppWhen(r.createdAt, timezone),
  }));
  return {
    rows,
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    spec: LEDGER_FACETS,
    totals: { credit: Number(totals.credit), debit: Number(totals.debit), net: Number(totals.net), currency },
  };
}

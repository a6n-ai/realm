import { parseSort } from "@foundry/design-system/list-sort";
import { parseFilterState } from "@/components/ds";
import { withListDates } from "@/lib/list/default-month";
import { CUSTOMER_SORT_KEYS, type CustomerDateBy } from "@/lib/customers/customer-list-keys";
import { CUSTOMER_SPEC, LATEST_STATUS_OPTIONS } from "@/lib/customers/customer-facets";

// Derived values, not columns: the full spec drives the filter UI, the DB condition is
// parsed without them and they go to listCustomersPage as custom filters.
const CUSTOM = ["planCompletesInDays", "activePlan", "customerType", "latestStatus"];
const DB_SPEC = CUSTOMER_SPEC.filter((s) => s.kind !== "select" || !CUSTOM.includes(s.field));
const DB_SPEC_NO_DATE = DB_SPEC.filter((s) => s.kind !== "dateRange");

/** The Customers listing's filters, sort and page from the URL. The page and its Excel export share it, so both list the same rows. */
export async function customerListQuery(raw: Record<string, string | undefined>) {
  const sp = await withListDates(raw);
  const sort = parseSort(sp, CUSTOMER_SORT_KEYS, { column: "latestOrder", dir: "desc" });
  const parsed = Number(sp.planCompletesInDays);
  const pick = <T extends string>(v: string | undefined, allowed: readonly T[]) => allowed.find((a) => a === v);
  const dateBy: CustomerDateBy = sp.dateBy === "ordered" ? "ordered" : "joined";
  // Order date: the range moves off users.created_at onto "placed an order in the range".
  const { condition, page } = parseFilterState(dateBy === "ordered" ? DB_SPEC_NO_DATE : DB_SPEC, sp);
  const ms = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  return {
    dateBy,
    sort,
    condition,
    page,
    custom: {
      planCompletesInDays: sp.planCompletesInDays && Number.isFinite(parsed) ? parsed : undefined,
      activePlan: pick(sp.activePlan, ["yes", "no"] as const),
      customerType: pick(sp.customerType, ["none", "ordered", "new", "repeat"] as const),
      latestStatus: pick(sp.latestStatus, LATEST_STATUS_OPTIONS.map((o) => o.value)),
      orderedIn: dateBy === "ordered" ? { from: ms(sp.from), to: ms(sp.to) } : undefined,
    },
  };
}

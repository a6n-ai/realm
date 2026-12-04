import { parseSort } from "@foundry/design-system/list-sort";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { can } from "@/lib/auth/guards";
import { listCustomerActivitiesPage, type CustomerActivitySortColumn } from "@/lib/customer-activity/customer-activities-list.service";
import { CUSTOMER_ACTIVITY_FACETS } from "@/lib/customer-activity/log-facets";
import { withListDates } from "@/lib/list/default-month";

const SORT_COLUMNS = ["time"] as const satisfies readonly CustomerActivitySortColumn[];

/** Null without customer:read: the rows name customers and what they changed. */
export async function notificationActivityPageData(search: Record<string, string | undefined>) {
  if (!(await can({ customer: ["read"] }))) return null;
  const params = await withListDates(search);
  const sort = parseSort(params, SORT_COLUMNS, { column: "time", dir: "desc" });
  const { condition, page } = parseFilterState(CUSTOMER_ACTIVITY_FACETS, params);
  const result = await listCustomerActivitiesPage(condition, page, sort);
  return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
}

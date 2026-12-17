import { parseSort } from "@foundry/design-system/list-sort";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import type { Db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { listCustomerActivitiesPageD1 } from "@/lib/customer-activity/customer-activities-list.service.d1";
import type { CustomerActivitySortColumn } from "@/lib/customer-activity/customer-activities-list.shape";
import { CUSTOMER_ACTIVITY_FACETS } from "@/lib/customer-activity/log-facets";
import { withListDatesD1 } from "@/lib/list/default-month.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

const SORT_COLUMNS = ["time"] as const satisfies readonly CustomerActivitySortColumn[];

/** Null without customer:read: the rows name customers and what they changed. */
export const notificationActivityPageDataD1 = (db: Db) => async (search: Record<string, string | undefined>) => {
  if (!(await can({ customer: ["read"] }))) return null;
  const { timezone } = await getAppSettingsD1(db);
  const params = withListDatesD1(search, timezone);
  const sort = parseSort(params, SORT_COLUMNS, { column: "time", dir: "desc" });
  const { condition, page } = parseFilterState(CUSTOMER_ACTIVITY_FACETS, params);
  const result = await listCustomerActivitiesPageD1(db, await resolveSessionVisibleOrgIds(await getSession()), await can({ finance: ["read"] }), condition, page, sort);
  return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
};

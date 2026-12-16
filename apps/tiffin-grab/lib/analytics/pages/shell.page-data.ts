import { resolveAnalyticsScope } from "@/lib/analytics/metrics/scope";
import { REVENUE_METHODS } from "@/lib/analytics/revenue.service";
import { getAnalyticsFilterOptions } from "@/lib/analytics/shared-filters";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { shellWith } from "./shell-core";

export const { analyticsScopeData, analyticsAccess, analyticsFilterData, analyticsShellData, analyticsTabScope } = shellWith({
  visibleOrgs: async () => resolveSessionVisibleOrgIds(await getSession()),
  resolveScope: async (sp) => resolveAnalyticsScope(sp, await getSession()),
  can,
  getAnalyticsFilterOptions,
  revenueMethods: REVENUE_METHODS,
});

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { firstAllowedTab, TAB_PERMS } from "@/app/(dashboard)/dashboard/analytics/tab-perms";
import * as overview from "@/lib/analytics/pages/overview.page-data";
import * as revenue from "@/lib/analytics/pages/revenue.page-data";
import { analyticsShellData, analyticsTabScope } from "@/lib/analytics/pages/shell.page-data";
import { can } from "@/lib/auth/guards";
import { guard } from "./guarded";

const query = z.record(z.string(), z.string());

export const loadAnalyticsShell = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ analytics: ["read"] });
  return analyticsShellData();
});

export const loadAnalyticsIndex = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ analytics: ["read"] });
  return firstAllowedTab(TAB_PERMS, (perms) => can(perms));
});

// Sections are returned unawaited: each streams to the browser as it resolves.
export const loadOverview = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/overview", data);
    if (tab.state !== "ready") return tab;
    const s = overview.overviewSources(tab.scope);
    return {
      state: tab.state,
      unit: overview.overviewUnit(tab.scope),
      stats: overview.overviewStats(s, data),
      trend: overview.overviewTrend(s),
      cohort: overview.overviewCohort(s),
      trial: overview.overviewTrial(s),
      status: overview.overviewStatus(s),
      scorecard: overview.overviewScorecard(s),
    };
  });

export const loadRevenue = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/revenue", data);
    if (tab.state !== "ready") return tab;
    const s = revenue.revenueSources(tab.scope);
    return {
      state: tab.state,
      ...revenue.revenueLayout(tab.scope),
      range: revenue.revenueRange(s),
      kpis: revenue.revenueKpis(s),
      trend: revenue.revenueTrend(s),
      calendar: revenue.revenueCalendar(s),
      owed: revenue.revenueOwed(s),
      statuses: revenue.revenueStatuses(s),
      methods: revenue.revenueMethods(s),
      discounts: revenue.revenueDiscounts(s),
      free: revenue.revenueFree(s),
      review: revenue.revenueNeedsReview(s),
    };
  });

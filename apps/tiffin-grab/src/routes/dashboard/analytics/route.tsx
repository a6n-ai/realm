import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AnalyticsFrame } from "@/app/(dashboard)/dashboard/analytics/analytics-frame";
import { AnalyticsTabs } from "@/app/(dashboard)/dashboard/analytics/analytics-tabs";
import { AnalyticsFilters } from "@/components/dashboard/analytics/analytics-filters";
import { loadAnalyticsShell } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics")({
  loader: () => loadAnalyticsShell(),
  component: function AnalyticsLayout() {
    const shell = Route.useLoaderData();
    if (shell.noAccess) return <AnalyticsFrame noAccess />;
    return (
      <AnalyticsFrame noAccess={false} tabs={<AnalyticsTabs allowed={shell.allowedTabs} />} filters={<AnalyticsFilters {...shell.filters} />}>
        <Outlet />
      </AnalyticsFrame>
    );
  },
});

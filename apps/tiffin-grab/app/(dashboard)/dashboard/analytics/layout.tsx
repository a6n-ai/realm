import { Suspense, type ReactNode } from "react";
import { AnalyticsFilters } from "@/components/dashboard/analytics/analytics-filters";
import { analyticsAccess, analyticsFilterData } from "@/lib/analytics/pages/shell.page-data";
import { requirePagePermission } from "@/lib/auth/guards.d1";
import type { Visible } from "@/lib/tenant/org-scope";
import { Skeleton } from "@foundry/ui/skeleton";
import { AnalyticsFrame } from "./analytics-frame";
import { AnalyticsTabs } from "./analytics-tabs";

export default async function AnalyticsLayout({ children }: { children: ReactNode }) {
  await requirePagePermission({ analytics: ["read"] });
  const { visible, noAccess, allowedTabs, finance, ticket } = await analyticsAccess();
  return (
    <AnalyticsFrame
      noAccess={noAccess}
      tabs={<Suspense fallback={null}><AnalyticsTabs allowed={allowedTabs} /></Suspense>}
      filters={<Suspense fallback={<Skeleton className="h-10 w-64" />}><SharedFilters visible={visible} finance={finance} ticket={ticket} /></Suspense>}
    >
      {children}
    </AnalyticsFrame>
  );
}

async function SharedFilters({ visible, finance, ticket }: { visible: Visible; finance: boolean; ticket: boolean }) {
  return <AnalyticsFilters {...await analyticsFilterData(visible, { finance, ticket })} />;
}

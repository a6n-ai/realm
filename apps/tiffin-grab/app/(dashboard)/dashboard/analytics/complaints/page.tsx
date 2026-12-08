import { Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { rankedHeight } from "@/components/dashboard/analytics/chart-math";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import {
  complaintsAttention,
  complaintsCalendar,
  complaintsCategories,
  complaintsKpis,
  complaintsLayout,
  complaintsPlans,
  complaintsRepeats,
  complaintsStatuses,
  complaintsSubcategories,
  complaintsZones,
} from "@/lib/analytics/pages/complaints.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { StatWireCards } from "../stat-wire-cards";
import {
  AttentionView,
  CategoriesView,
  ComplaintCalendarView,
  ComplaintPlansView,
  ComplaintsFrame,
  ComplaintStatusesView,
  RepeatsView,
  SubcategoriesView,
  ZonesView,
} from "./complaints-views";

export default async function ComplaintsAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/complaints", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const chart = <ChartSkeleton />;
  const ranked = <ChartSkeleton height={rankedHeight(9)} />;
  return (
    <Can perms={{ ticket: ["read"] }} fallback={<NoAccessNote />}>
      <ComplaintsFrame
        kpis={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Kpis scope={scope} /></Suspense>}
        attention={<Suspense fallback={chart}><Attention scope={scope} /></Suspense>}
        calendar={<Suspense fallback={<ChartSkeleton height={complaintsLayout(scope).calendarHeight} />}><Calendar scope={scope} /></Suspense>}
        zones={<Suspense fallback={ranked}><Zones scope={scope} /></Suspense>}
        categories={<Suspense fallback={ranked}><Categories scope={scope} /></Suspense>}
        subcategories={<Suspense fallback={<ChartSkeleton height={rankedHeight(11)} />}><Subcategories scope={scope} /></Suspense>}
        statuses={<Suspense fallback={chart}><Statuses scope={scope} /></Suspense>}
        plans={<Suspense fallback={chart}><Plans scope={scope} /></Suspense>}
        repeats={<Suspense fallback={chart}><Repeats scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Kpis({ scope }: Props) {
  return <StatWireCards items={await complaintsKpis(scope)} />;
}
async function Attention({ scope }: Props) {
  return <AttentionView cards={await complaintsAttention(scope)} />;
}
async function Calendar({ scope }: Props) {
  return <ComplaintCalendarView data={await complaintsCalendar(scope)} />;
}
async function Zones({ scope }: Props) {
  return <ZonesView rows={await complaintsZones(scope)} />;
}
async function Categories({ scope }: Props) {
  return <CategoriesView rows={await complaintsCategories(scope)} />;
}
async function Subcategories({ scope }: Props) {
  return <SubcategoriesView rows={await complaintsSubcategories(scope)} />;
}
async function Statuses({ scope }: Props) {
  return <ComplaintStatusesView parts={await complaintsStatuses(scope)} />;
}
async function Plans({ scope }: Props) {
  return <ComplaintPlansView parts={await complaintsPlans(scope)} />;
}
async function Repeats({ scope }: Props) {
  return <RepeatsView items={await complaintsRepeats(scope)} />;
}

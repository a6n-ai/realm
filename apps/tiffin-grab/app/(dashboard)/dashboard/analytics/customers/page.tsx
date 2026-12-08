import { Suspense } from "react";
import { Can, NoAccessNote } from "@/components/auth/can";
import { scopeOrAlert } from "@/components/dashboard/analytics/franchise-unavailable";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { AnalyticsStatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { customersCalendar, customersCities, customersLayout, customersMix, customersSignups, customersStats } from "@/lib/analytics/pages/customers.page-data";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { requirePagePermission } from "@/lib/auth/guards";
import { StatWireCards } from "../stat-wire-cards";
import { CitiesView, CustomersFrame, MixView, SignupCalendarView, SignupsView } from "./customers-views";

export default async function CustomersAnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePagePermission({ analytics: ["read"] });
  const resolved = await scopeOrAlert("/dashboard/analytics/customers", await searchParams);
  if (!resolved.scope) return resolved.alert;
  const { scope } = resolved;
  const { unit, calendarHeight } = customersLayout(scope);
  const chart = <ChartSkeleton />;
  return (
    <Can perms={{ customer: ["read"], order: ["read"] }} fallback={<NoAccessNote />}>
      <CustomersFrame
        unit={unit}
        stats={<Suspense fallback={<AnalyticsStatCardsSkeleton rows={1} />}><Stats scope={scope} /></Suspense>}
        signups={<Suspense fallback={chart}><Signups scope={scope} /></Suspense>}
        calendar={<Suspense fallback={<ChartSkeleton height={calendarHeight} />}><Calendar scope={scope} /></Suspense>}
        mix={<Suspense fallback={chart}><Mix scope={scope} /></Suspense>}
        cities={<Suspense fallback={chart}><Cities scope={scope} /></Suspense>}
      />
    </Can>
  );
}

type Props = { scope: AnalyticsScope };

async function Stats({ scope }: Props) {
  return <StatWireCards items={await customersStats(scope)} />;
}
async function Signups({ scope }: Props) {
  return <SignupsView data={await customersSignups(scope)} />;
}
async function Calendar({ scope }: Props) {
  return <SignupCalendarView data={await customersCalendar(scope)} />;
}
async function Mix({ scope }: Props) {
  return <MixView parts={await customersMix(scope)} />;
}
async function Cities({ scope }: Props) {
  return <CitiesView rows={await customersCities(scope)} />;
}

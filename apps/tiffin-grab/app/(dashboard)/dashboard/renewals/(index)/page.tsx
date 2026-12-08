import { Suspense } from "react";
import { Skeleton } from "@foundry/ui/skeleton";
import type { FacetDef } from "@/components/ds";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { requirePagePermission } from "@/lib/auth/guards";
import type { RenewalsFilter } from "@/lib/renewals/filters";
import { renewalCounts, renewalPlanList, renewalsFrame, renewedCustomerList } from "@/lib/renewals/renewals.page-data";
import { renewalFacets } from "@/lib/renewals/renewals-facets";
import { RenewalsChrome } from "../renewals-chrome";
import { RenewalFactsLegend } from "../fact-tags";
import { RenewalCards } from "../renewal-cards";
import { RenewalsExportButton } from "../renewals-export-button";
import { RenewalsList, RenewalsListSkeleton, RenewedCustomersList, RenewedCustomersListSkeleton } from "../renewals-list";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function RenewalsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ order: ["read"] });
  const { f, timezone, ownerOptions, canWallet, canFinance, page, size } = await renewalsFrame(await searchParams);
  const spec = renewalFacets(f, ownerOptions, canFinance);
  return (
    <RenewalsChrome
      f={f}
      timezone={timezone}
      actions={
        <Suspense fallback={<Skeleton className="h-9 w-24" />}>
          <RenewalsExportButton />
        </Suspense>
      }
      stats={
        <Suspense key={`${f.tab}:${f.type}:${f.dateBy}:${f.from}:${f.to}`} fallback={<StatCardsSkeleton count={5} />}>
          <CardsData f={f} timezone={timezone} />
        </Suspense>
      }
      listAction={f.tab === "customers" ? undefined : <RenewalFactsLegend />}
      list={
        // Keyed by tab only: a search or page change keeps the list, and its search box, until the rows arrive.
        <Suspense
          key={`${f.tab}:${f.type}`}
          fallback={f.tab === "customers" ? <RenewedCustomersListSkeleton /> : <RenewalsListSkeleton />}
        >
          {f.tab === "customers" ? (
            <RenewedCustomersData f={f} page={page} size={size} spec={spec} canFinance={canFinance} />
          ) : (
            <RenewalsData f={f} page={page} size={size} spec={spec} canWallet={canWallet} canFinance={canFinance} />
          )}
        </Suspense>
      }
    />
  );
}

async function CardsData({ f, timezone }: { f: RenewalsFilter; timezone: string }) {
  return <RenewalCards f={f} timezone={timezone} c={await renewalCounts(f)} />;
}

type ListProps = { f: RenewalsFilter; page: number; size: number; spec: FacetDef[]; canFinance: boolean };

async function RenewalsData({ f, page, size, spec, canWallet, canFinance }: ListProps & { canWallet: boolean }) {
  const list = await renewalPlanList(f, page, size);
  return <RenewalsList {...list} page={page} size={size} trial={f.type === "trial"} spec={spec} canWallet={canWallet} canFinance={canFinance} />;
}

async function RenewedCustomersData({ f, page, size, spec, canFinance }: ListProps) {
  const list = await renewedCustomerList(f, page, size);
  return <RenewedCustomersList {...list} page={page} size={size} spec={spec} canFinance={canFinance} />;
}

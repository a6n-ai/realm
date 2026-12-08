import { Suspense } from "react";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { can, requirePagePermission } from "@/lib/auth/guards";
import { customerListData, customersFrame, customerStats, newCustomerData, pendingInvites } from "@/lib/customers/customers-list.page-data";
import type { CustomerSortColumn } from "@/lib/services/customers.service";
import { Skeleton } from "@foundry/ui/skeleton";
import { CustomersChrome } from "../customers-chrome";
import { CustomersListSkeleton } from "../customers-list";
import { CustomerPaymentsListSkeleton } from "../customer-payments-list";
import { CustomersExportButton } from "../customers-export-button";
import { CustomersTable, CustomerStatCards, InvitePending, NewCustomerButton } from "../customers-view";

const CUSTOMER_READ = { customer: ["read"] };

type SearchParams = Promise<Record<string, string | undefined>>;

// The shell awaits only searchParams (to pick the tab); each data child below streams
// into its own <Suspense> with a skeleton that mirrors it, so the header paints at once
// and the action button and table fill in as their data resolves.
export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const { canFinance, tab, dateBy } = await customersFrame(sp);
  return (
    <CustomersChrome
      lead={<MarkSectionRead section="customers" />}
      actions={
        <Suspense fallback={<Skeleton className="h-9 w-32" />}>
          <NewCustomerAction />
        </Suspense>
      }
      dateBy={dateBy}
      stats={
        <Suspense fallback={<StatCardsSkeleton count={5} />}>
          <CustomersStats searchParams={searchParams} />
        </Suspense>
      }
      tab={tab}
      showPayments={canFinance}
      searchParams={sp}
      listAction={
        <Suspense fallback={null}>{tab === "payments" ? <CustomersExportButton /> : <InvitePendingAction />}</Suspense>
      }
      list={
        <Suspense fallback={tab === "payments" ? <CustomerPaymentsListSkeleton /> : <CustomersListSkeleton />}>
          <CustomersData searchParams={searchParams} tab={tab} />
        </Suspense>
      }
    />
  );
}

async function InvitePendingAction() {
  return <InvitePending count={await pendingInvites()} />;
}

async function CustomersStats({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission(CUSTOMER_READ);
  return <CustomerStatCards stats={await customerStats(await searchParams)} />;
}

async function CustomersData({ searchParams, tab }: { searchParams: SearchParams; tab: "all" | "payments" }) {
  await requirePagePermission(CUSTOMER_READ);
  if (tab === "payments") await requirePagePermission({ finance: ["read"] });
  const canFinance = await can({ finance: ["read"] });
  return <CustomersTable tab={tab} canFinance={canFinance} list={await customerListData(await searchParams, canFinance)} />;
}

async function NewCustomerAction() {
  return <NewCustomerButton data={await newCustomerData()} />;
}

export type { CustomerSortColumn };

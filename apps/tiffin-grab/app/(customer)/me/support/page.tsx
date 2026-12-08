import { Suspense } from "react";
import { SupportHeaderView, SupportHomeView } from "@/components/customer/support/support-home-view";
import { SupportHoursSlot } from "@/components/customer/support/support-hours-slot";
import { TicketsList, TicketsListSkeleton } from "@/components/customer/support/tickets-list";
import { readUserRow } from "@/lib/account/current-user";
import { requireCustomerSession } from "@/lib/account/customer";
import { supportListData, supportOrderOptions } from "@/lib/support/support.page-data";

type SearchParams = Promise<{ orderId?: string }>;

export default function SupportPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <SupportHomeView
      header={
        <Suspense fallback={<SupportHeaderView />}>
          <SupportHeader searchParams={searchParams} />
        </Suspense>
      }
      hours={
        <Suspense fallback={null}>
          <SupportHoursSlot />
        </Suspense>
      }
      tickets={
        <Suspense fallback={<TicketsListSkeleton />}>
          <TicketsData />
        </Suspense>
      }
    />
  );
}

async function SupportHeader({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireCustomerSession();
  return <SupportHeaderView options={await supportOrderOptions(session.user.id, await searchParams)} />;
}

async function TicketsData() {
  const session = await requireCustomerSession();
  return <TicketsList {...await supportListData((await readUserRow(session.user.id)).id)} />;
}

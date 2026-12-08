import { Suspense } from "react";
import { NewTicketFormSkeleton } from "@/components/customer/support/new-ticket-form";
import { NewTicketFormView, NewTicketView } from "@/components/customer/support/new-ticket-view";
import { SupportHoursSlot } from "@/components/customer/support/support-hours-slot";
import { requireCustomerSession } from "@/lib/account/customer";
import { supportOrderOptions } from "@/lib/support/support.page-data";

type SearchParams = Promise<{ orderId?: string; date?: string }>;

export default function NewTicketPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <NewTicketView
      hours={
        <Suspense fallback={null}>
          <SupportHoursSlot compact />
        </Suspense>
      }
    >
      <Suspense fallback={<NewTicketFormSkeleton />}>
        <TicketFormData searchParams={searchParams} />
      </Suspense>
    </NewTicketView>
  );
}

async function TicketFormData({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireCustomerSession();
  return <NewTicketFormView options={await supportOrderOptions(session.user.id, await searchParams)} />;
}

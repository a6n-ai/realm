import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import { PageHeader } from "@/components/kit";
import { TicketThreadSkeleton } from "@/components/customer/support/ticket-thread";
import { TicketThreadView, TicketView } from "@/components/customer/support/ticket-view";
import { requireCustomerSession } from "@/lib/account/customer";
import { supportThreadData } from "@/lib/support/support.page-data";
import { ticketsService } from "@/lib/support/tickets.service";

export default function TicketThreadPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <TicketView
      header={
        <Suspense fallback={<PageHeader eyebrow="Support ticket" title="Support ticket" />}>
          <TicketHeader params={params} />
        </Suspense>
      }
    >
      <Suspense fallback={<TicketThreadSkeleton />}>
        <TicketThreadData params={params} />
      </Suspense>
    </TicketView>
  );
}

async function TicketHeader({ params }: { params: Promise<{ id: string }> }) {
  await requireCustomerSession();
  const { id } = await params;

  let ticket;
  try {
    ticket = await ticketsService.readAccessible(id);
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ForbiddenError || e instanceof AuthError) notFound();
    throw e;
  }

  return <PageHeader eyebrow="Support ticket" title={ticket.subject} />;
}

async function TicketThreadData({ params }: { params: Promise<{ id: string }> }) {
  await requireCustomerSession();
  const data = await supportThreadData((await params).id);
  if (!data) notFound();
  return <TicketThreadView data={data} />;
}

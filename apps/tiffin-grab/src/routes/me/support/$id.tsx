import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@/components/customer/page-loading";
import { TicketThreadView, TicketView } from "@/components/customer/support/ticket-view";
import { PageHeader } from "@/components/kit";
import { loadTicket } from "../../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/support/$id")({
  preload: false,
  loader: ({ params }) => loadTicket({ data: params.id }),
  pendingComponent: PageLoading,
  component: function Ticket() {
    const data = Route.useLoaderData();
    return (
      <TicketView header={<PageHeader eyebrow="Support ticket" title={data.ticket.subject} />}>
        <TicketThreadView key={data.ticket.publicId} data={data} />
      </TicketView>
    );
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { TicketsSkeleton, TicketsView } from "@/app/(dashboard)/dashboard/tickets/tickets-view";
import { loadTickets } from "../../../lib/tickets.fns";

export const Route = createFileRoute("/dashboard/tickets/")({
  loader: () => loadTickets(),
  pendingComponent: TicketsSkeleton,
  component: function TicketsPage() {
    return <TicketsView {...Route.useLoaderData()} />;
  },
});

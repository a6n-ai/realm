import { createFileRoute } from "@tanstack/react-router";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { LifeBuoyIcon } from "lucide-react";
import { TicketView } from "@/app/(dashboard)/dashboard/tickets/[id]/ticket-view";
import { loadTicket } from "../../../lib/tickets.fns";

export const Route = createFileRoute("/dashboard/tickets/$id")({
  loader: ({ params }) => loadTicket({ data: params.id }),
  pendingComponent: () => <LoadingView icon={LifeBuoyIcon} title="Ticket" layout="detail" />,
  component: function TicketPage() {
    return <TicketView {...Route.useLoaderData()} />;
  },
});

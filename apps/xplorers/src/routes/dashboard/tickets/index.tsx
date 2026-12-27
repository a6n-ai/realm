import { createFileRoute } from "@tanstack/react-router";
import { LifeBuoyIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { TicketsView } from "@/app/(dashboard)/dashboard/tickets/tickets-view";
import { loadTickets } from "../../../lib/tickets.fns";

export const Route = createFileRoute("/dashboard/tickets/")({
  loader: () => loadTickets(),
  pendingComponent: () => <LoadingView icon={LifeBuoyIcon} title="Tickets" subtitle="Customer support chats." layout="list" toolbar columns={5} />,
  component: function TicketsPage() {
    return <TicketsView {...Route.useLoaderData()} />;
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { TicketView } from "@/app/(customer)/me/support/[id]/ticket-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeTicket } from "../../../lib/customer.fns";

export const Route = createFileRoute("/me/support/$id")({
  loader: ({ params }) => loadMeTicket({ data: params.id }),
  pendingComponent: PageSkeleton,
  component: function MeTicket() {
    return <TicketView {...Route.useLoaderData()} />;
  },
});

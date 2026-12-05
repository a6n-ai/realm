import { createFileRoute } from "@tanstack/react-router";
import { OrbLoading } from "@/components/customer/orb-loading";
import { NewTicketFormView, NewTicketView } from "@/components/customer/support/new-ticket-view";
import { SupportHoursNote } from "@/components/customer/support/support-hours";
import { loadNewTicket } from "../../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/support/new")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ orderId: search.orderId, date: search.date }),
  loader: ({ deps }) => loadNewTicket({ data: deps }),
  pendingComponent: OrbLoading,
  component: function NewTicket() {
    const { options, hours } = Route.useLoaderData();
    return (
      <NewTicketView hours={hours ? <SupportHoursNote view={hours} compact /> : null}>
        <NewTicketFormView options={options} />
      </NewTicketView>
    );
  },
});

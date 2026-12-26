import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@/components/customer/page-loading";
import { SupportHeaderView, SupportHomeView } from "@/components/customer/support/support-home-view";
import { SupportHoursNote } from "@/components/customer/support/support-hours";
import { TicketsList } from "@/components/customer/support/tickets-list";
import { loadSupport } from "../../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/support/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ orderId: search.orderId }),
  loader: ({ deps }) => loadSupport({ data: deps }),
  pendingComponent: () => <PageLoading header={{ eyebrow: "Support", title: "How can we", accent: "help?", subtitle: "Pick a topic or start a new ticket. We reply right here." }} />,
  component: function Support() {
    const { tickets, timezone, options, hours } = Route.useLoaderData();
    return (
      <SupportHomeView
        header={<SupportHeaderView options={options} />}
        hours={hours ? <SupportHoursNote view={hours} /> : null}
        tickets={<TicketsList tickets={tickets} timezone={timezone} />}
      />
    );
  },
});

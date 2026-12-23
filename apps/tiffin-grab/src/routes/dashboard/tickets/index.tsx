import { createFileRoute } from "@tanstack/react-router";
import { AlertCircleIcon, CheckCircleIcon, HourglassIcon, InboxIcon, TicketIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/tickets/(index)/loading";
import { SupportHoursDialog } from "@/app/(dashboard)/dashboard/tickets/support-hours-dialog";
import { TicketsChrome } from "@/app/(dashboard)/dashboard/tickets/tickets-chrome";
import { TicketsList } from "@/app/(dashboard)/dashboard/tickets/tickets-list";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { StatCards } from "@/components/dashboard/stat-cards";
import { loadTicketQueue } from "../../../lib/tickets.fns";

export const Route = createFileRoute("/dashboard/tickets/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps }) => loadTicketQueue({ data: deps.search }),
  pendingComponent: Loading,
  component: function Tickets() {
    const { supportHours, stats, list } = Route.useLoaderData();
    return (
      <TicketsChrome
        lead={<MarkSectionRead section="tickets" />}
        actions={supportHours ? <SupportHoursDialog value={supportHours} /> : null}
        stats={
          <StatCards
            items={[
              { icon: TicketIcon, label: "Created", hint: "in selected dates", ...stats.created },
              { icon: InboxIcon, label: "Open", hint: "open · in-progress · waiting", ...stats.open },
              { icon: HourglassIcon, label: "Waiting on customer", hint: "staff replied, customer hasn't", ...stats.waiting },
              { icon: AlertCircleIcon, label: "Overdue", hint: "waiting on staff > 24h", tone: stats.overdue.value > 0 ? "bad" : undefined, ...stats.overdue },
              { icon: CheckCircleIcon, label: "Resolved", hint: "resolved · closed", ...stats.resolved },
            ]}
          />
        }
        list={<TicketsList {...list} />}
      />
    );
  },
});

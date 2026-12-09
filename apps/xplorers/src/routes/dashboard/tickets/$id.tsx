import { createFileRoute } from "@tanstack/react-router";
import { LifeBuoyIcon } from "lucide-react";
import { ChatMessageListSkeleton, PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { ReplyBoxSkeleton, TicketControlsSkeleton } from "@/app/(dashboard)/dashboard/tickets/[id]/ticket-controls";
import { TicketView } from "@/app/(dashboard)/dashboard/tickets/[id]/ticket-view";
import { loadTicket } from "../../../lib/tickets.fns";

export const Route = createFileRoute("/dashboard/tickets/$id")({
  loader: ({ params }) => loadTicket({ data: params.id }),
  pendingComponent: () => (
    <PageShell>
      <PageHeader icon={LifeBuoyIcon} title="Ticket" />
      <SectionCard title="Details">
        <TicketControlsSkeleton />
      </SectionCard>
      <SectionCard title="Conversation">
        <div className="space-y-4">
          <ChatMessageListSkeleton />
          <ReplyBoxSkeleton />
        </div>
      </SectionCard>
    </PageShell>
  ),
  component: function TicketPage() {
    return <TicketView {...Route.useLoaderData()} />;
  },
});

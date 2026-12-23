import { LifeBuoyIcon } from "lucide-react";
import { BackButton, PageHeader, PageShell } from "@foundry/design-system";
import { TicketThread } from "@/components/customer/support/ticket-thread";
import type { ticketPageData } from "@/lib/customer/support.page-data";

export function TicketView({ ticket, messages, timezone }: Awaited<ReturnType<typeof ticketPageData>>) {
  return (
    <PageShell>
      <BackButton href="/me/support" label="Support" />
      <PageHeader icon={LifeBuoyIcon} title={ticket.subject} subtitle="Reply below if you need to add more detail." />
      <TicketThread ticket={ticket} messages={messages} timezone={timezone} />
    </PageShell>
  );
}

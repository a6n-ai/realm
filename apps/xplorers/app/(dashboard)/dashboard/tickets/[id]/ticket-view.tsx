import { LifeBuoyIcon } from "lucide-react";
import { ChatMessageList, PageHeader, PageShell, SectionCard, type ChatMessage } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { STATUS_LABEL, STATUS_TONE } from "@/components/customer/support/parts";
import type { ticketPageData } from "@/lib/customer/support.page-data";
import type { TicketStatus } from "@/lib/services/tickets.service";
import { categoryLabel, subcategoryLabel } from "@/lib/support/ticket-taxonomy";
import { formatSessionDay } from "@/lib/sessions/format";
import { ReplyBox, TicketControls } from "./ticket-controls";

export function TicketView({ ticket, messages, timezone }: Awaited<ReturnType<typeof ticketPageData>>) {
  const status = ticket.status as TicketStatus;
  const sub = subcategoryLabel(ticket.category, ticket.subcategory);
  const closed = status === "resolved" || status === "closed";
  const fmt = (t: number) => formatSessionDay(new Date(t), timezone);

  return (
    <PageShell>
      <PageHeader icon={LifeBuoyIcon} title={ticket.subject} />

      <SectionCard title="Details">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
            <Badge variant="secondary">{categoryLabel(ticket.category)}</Badge>
            {sub ? <Badge variant="outline">{sub}</Badge> : null}
            <span className="text-muted-foreground text-sm">Opened {fmt(ticket.createdAt)}</span>
          </div>
          <TicketControls ticketId={ticket.publicId} status={status} />
        </div>
      </SectionCard>

      <SectionCard title="Conversation">
        <div className="space-y-4">
          <ChatMessageList
            className="space-y-3 pb-2"
            messages={messages.map(
              (m): ChatMessage => ({
                id: m.publicId,
                kind: m.authorType === "system" ? "system" : m.authorType === "staff" ? "mine" : "theirs",
                body: m.body,
                meta: m.authorType === "system" ? fmt(m.createdAt) : `${m.authorType === "staff" ? "You" : "Customer"} · ${fmt(m.createdAt)}`,
                attachments: m.attachments,
              }),
            )}
          />
          <ReplyBox ticketId={ticket.publicId} closed={closed} channel={`ticket:${ticket.publicId}`} peerRole="customer" />
        </div>
      </SectionCard>
    </PageShell>
  );
}

"use client";

import { MessageCircle } from "lucide-react";
import { formatEpoch } from "@/lib/format/datetime";
import type { CustomerTicketRow } from "@/lib/support/tickets.service";

type ListedTicket = Pick<CustomerTicketRow, "publicId" | "status" | "category" | "subject" | "createdAt">;
import type { TicketStatusValue as TicketStatus } from "@/lib/support/ticket-status";
import { EmptyState, ListGroup, ListRow, Pill, Skeleton } from "@/components/kit";
import { categoryLabel } from "@/lib/support/ticket-taxonomy";
import { STATUS_LABEL, STATUS_TONE } from "./parts";
import { topicFor } from "./topics";
import { ListGroupSkeleton } from "@/components/kit/skeleton-parts";

const DONE = new Set<string>(["resolved", "closed"]);

function TicketSection({ title, hint, tickets, timezone, empty }: { title: string; hint: string; tickets: ListedTicket[]; timezone: string; empty: string }) {
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-body font-semibold">{title}</h2>
          <p className="text-footnote text-[var(--muted-foreground)]">{hint}</p>
        </div>
        {tickets.length > 0 ? <span className="text-footnote font-semibold tabular-nums text-[var(--muted-foreground)]">{tickets.length}</span> : null}
      </div>
      {tickets.length === 0 ? (
        <p className="c-surface rounded-2xl bg-card px-4 py-5 text-sm text-[var(--muted-foreground)]">{empty}</p>
      ) : (
        <ListGroup>
          {tickets.map((t) => {
            const status = t.status as TicketStatus;
            const topic = topicFor(t.category);
            return (
              <ListRow
                key={t.publicId}
                icon={<topic.icon />}
                tint={topic.tint}
                href={`/me/support/${t.publicId}`}
                label={t.subject}
                sublabel={`${categoryLabel(t.category)} · ${formatEpoch(t.createdAt, { timeZone: timezone, mode: "date", locale: "en-CA" })}`}
                value={<Pill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>}
              />
            );
          })}
        </ListGroup>
      )}
    </section>
  );
}

export function TicketsList({ tickets, timezone }: { tickets: ListedTicket[]; timezone: string }) {
  if (tickets.length === 0) {
    return (
      <EmptyState
        icon={<MessageCircle className="size-6" />}
        title="No chats yet"
        body="Pick a topic above or tap New ticket, and we'll reply here."
      />
    );
  }
  return (
    <nav aria-label="My chats" className="space-y-6">
      <TicketSection title="Current chats" hint="Still open with our team." tickets={tickets.filter((t) => !DONE.has(t.status))} timezone={timezone} empty="Nothing open right now." />
      <TicketSection title="History" hint="Completed and closed chats." tickets={tickets.filter((t) => DONE.has(t.status))} timezone={timezone} empty="No past chats yet." />
    </nav>
  );
}

// Current chats + History, as TicketsList lays them out: titled sections of topic-tile rows with a status pill and chevron.
export function TicketsListSkeleton() {
  return (
    <div className="space-y-6">
      {[2, 3].map((rows, s) => (
        <div key={s} className="space-y-2">
          <div className="space-y-1">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-[18px] w-44" />
          </div>
          <ListGroupSkeleton rows={rows} chevron />
        </div>
      ))}
    </div>
  );
}

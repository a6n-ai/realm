import { type ChatMessage, ChatMessageList, type MessageComposerTyping, PresenceDot, useMessageComposer } from "@foundry/design-system";
import { usePresence, useTyping } from "@foundry/realtime/client";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Paperclip } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Choice } from "../../../../components/customers/forms";
import { PageHeader } from "../../../../components/shell/page-header";
import { time } from "../../../../components/subscribe/support/parts";
import { BubbleAttachments, FilePickerInput, PickedFiles } from "../../../../components/tickets/attachments";
import { composerAction, dropPicksAcrossNote, removePick, thumbnailOrExplain, toAttachments, withDayChips } from "../../../../components/tickets/chat";
import { stopTyping, useRefreshOn } from "../../../../components/tickets/live";
import { Stars } from "../../../../components/tickets/stars";
import { errorText } from "../../../../lib/error-copy";
import { categoryLabels } from "../../../../lib/tickets/categories";
import { isDone, type MessageKind, PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, STATUSES, type UpdateTicketInput } from "../../../../lib/tickets/schemas";
import type { TicketDetail, TicketMessageRow } from "../../../../lib/tickets/service";
import { addMessageFormFn, ticketFn, updateTicketFn } from "../../../../lib/tickets/tickets.fns";

export const Route = createFileRoute("/app/staff/tickets/$id")({
  loader: ({ params }) => ticketFn({ data: { id: params.id } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Ticket" crumbs={[{ label: "Tickets", to: "/app/staff/tickets" }, { label: "Ticket" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TicketPage,
});

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const KINDS: { kind: MessageKind; label: string; submit: string; placeholder: string }[] = [
  { kind: "reply", label: "Reply to customer", submit: "Send reply", placeholder: "Emailed to the customer…" },
  { kind: "note", label: "Internal note", submit: "Save note", placeholder: "Only staff see this…" },
  { kind: "customer", label: "Customer said", submit: "Save", placeholder: "What they told you by phone or WhatsApp…" },
];

const WHY = Object.fromEntries(["not_found", "ticket_closed", "invalid", "too_many_files", "too_big", "bad_type", "forbidden", "unauthorized", "bad_origin", "password_required", "no_organization", "Request too large", "Length required"].map((code) => [code, errorText(new Error(code))]));

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

type StaffChatMessage = ChatMessage & { internal?: boolean };

// The package does not export its default bubble; these are its classes, plus the dashed note.
function Bubble({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const m: StaffChatMessage = message;
  return (
    <div className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      <div
        className={cn(
          "max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm sm:max-w-[85%]",
          mine ? "rounded-br-sm" : "rounded-bl-sm",
          m.internal ? "border border-dashed border-muted-foreground bg-card" : mine ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        {m.body ? <p className="whitespace-pre-wrap break-words">{m.body}</p> : null}
        <BubbleAttachments attachments={m.attachments} spaced={Boolean(m.body)} />
      </div>
      <span className="text-xs text-muted-foreground">{m.meta}</span>
    </div>
  );
}

const UI = { Bubble };

function toChat(m: TicketMessageRow, customer: string): StaffChatMessage {
  if (m.authorType === "system") return { id: m.id, kind: "system", body: m.body, meta: [m.authorName, time(m.createdAt)].filter(Boolean).join(" · ") };
  const theirs = m.authorType === "customer";
  const who = theirs ? customer : (m.authorName ?? "Staff");
  return {
    id: m.id,
    kind: theirs ? "theirs" : "mine",
    body: m.body,
    internal: m.internal,
    meta: `${who}${m.internal ? " · Internal note" : ""} · ${time(m.createdAt)}`,
    attachments: toAttachments(m.id, m.attachments),
  };
}

// Keyed by ticket, so a draft or a typing state never follows to another ticket.
function Conversation({ ticket, canUpdate }: { ticket: TicketDetail; canUpdate: boolean }) {
  const channel = `ticket:${ticket.id}`;
  useRefreshOn(channel);
  const typing = useTyping(channel, "customer");
  const online = usePresence(channel, "customer");
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Conversation</h2>
        <PresenceDot online={online} label={ticket.customerName} />
      </div>
      <div role="log" aria-label="Messages">
        <ChatMessageList ui={UI} messages={withDayChips(ticket.messages, (m) => toChat(m, ticket.customerName))} />
      </div>
      {typing.peerTyping ? (
        <p role="status" className="text-xs text-muted-foreground">
          {ticket.customerName} is typing...
        </p>
      ) : null}
      {canUpdate ? <ReplyForm ticket={ticket} channel={channel} typing={typing} /> : null}
    </section>
  );
}

function ReplyForm({ ticket, channel, typing }: { ticket: TicketDetail; channel: string; typing: MessageComposerTyping }) {
  const done = isDone(ticket.status);
  const [kind, setKind] = useState<MessageKind>(done ? "note" : "reply");
  // A reply typed before the ticket was closed stays a reply: it is held, never saved as a note.
  const blocked = done && kind !== "note";
  const current = KINDS.find((k) => k.kind === kind)!;
  const unsent = kind === "reply" && !ticket.hasEmail;
  const composer = useMessageComposer({
    makeThumbnail: thumbnailOrExplain,
    // Only a reply may ping: a note or "customer said" must never show the customer "typing...".
    typing: kind === "reply" && !done ? typing : undefined,
    action: composerAction(async (form) => {
      form.set("id", ticket.id);
      form.set("kind", kind);
      const res = await addMessageFormFn({ data: form });
      if (res.ok) toast.success(kind === "reply" && !unsent ? "Reply sent" : "Saved");
      return res;
    }, WHY),
  });

  function pick(next: MessageKind) {
    if (kind === "reply" && next !== "reply") stopTyping(channel);
    dropPicksAcrossNote(composer, kind, next);
    setKind(next);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        composer.submit();
      }}
      className="grid gap-2 border-t pt-3"
    >
      {done ? <p className="text-sm text-muted-foreground">This ticket is {STATUS_LABEL[ticket.status].toLowerCase()}. Change its status to reply. You can still add a note.</p> : null}
      <div role="group" aria-label="Kind of message" className="flex flex-wrap gap-1">
        {KINDS.map((k) => (
          <Button key={k.kind} type="button" size="sm" variant={k.kind === kind ? "secondary" : "ghost"} aria-pressed={k.kind === kind} disabled={done && k.kind !== "note"} onClick={() => pick(k.kind)}>
            {k.label}
          </Button>
        ))}
      </div>
      <Textarea aria-label={current.label} rows={3} maxLength={4000} value={composer.body} onChange={(e) => composer.onBodyChange(e.target.value)} placeholder={current.placeholder} />
      <FilePickerInput inputRef={composer.inputRef} onPick={composer.addFiles} />
      <PickedFiles files={composer.files} pending={composer.pending} onRemove={(i) => removePick(composer, i)} tone="staff" />
      {composer.error ? (
        <p role="alert" className="text-xs text-destructive">
          {composer.error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="secondary" size="sm" svgOnly disabled={composer.pending || blocked} aria-label="Attach images" onClick={() => composer.inputRef.current?.click()}>
            <Paperclip aria-hidden className="size-4" />
          </Button>
          <p className="text-xs text-muted-foreground">{unsent ? `${ticket.customerName} has no email address, so this reply is saved but not sent.` : ""}</p>
        </div>
        <Button type="submit" size="sm" disabled={composer.pending || blocked || (!composer.body.trim() && composer.files.length === 0)}>
          {unsent ? "Save reply" : current.submit}
        </Button>
      </div>
    </form>
  );
}

function TicketPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  if (!data) return <DeniedState />;
  const t = data.ticket;
  if (!t) return <ErrorState error={new Error("not_found")} errorText={errorText} />;
  const change = (patch: Omit<UpdateTicketInput, "id">) =>
    void runAction(() => updateTicketFn({ data: { id: t.id, ...patch } }), "Ticket updated", () => router.invalidate(), errorText);
  const label = categoryLabels(data.categories, t.category, t.subcategory);
  const owners = [{ value: "none", label: "No owner" }, ...data.staff.map((s) => ({ value: s.id, label: s.name }))];
  // An owner who has since left still shows by name.
  if (t.ownerId && !owners.some((o) => o.value === t.ownerId)) owners.push({ value: t.ownerId, label: t.ownerName ?? "Former staff" });

  return (
    <>
      <PageHeader title={t.subject} crumbs={[{ label: "Tickets", to: "/app/staff/tickets" }, { label: t.subject }]} badge={<Badge variant="secondary">{STATUS_LABEL[t.status]}</Badge>} />
      <div className="grid gap-4 px-4 pb-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">Ticket</h2>
          <dl>
            <Row label="Status">
              {data.canUpdate ? <Choice id="tkt-status" value={t.status} onChange={(status) => change({ status })} placeholder="Status" options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} /> : STATUS_LABEL[t.status]}
            </Row>
            <Row label="Priority">
              {data.canUpdate ? <Choice id="tkt-priority" value={t.priority} onChange={(priority) => change({ priority })} placeholder="Priority" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} /> : PRIORITY_LABEL[t.priority]}
            </Row>
            <Row label="Owner">
              {data.canUpdate ? <Choice id="tkt-owner" value={t.ownerId ?? "none"} onChange={(owner) => change({ ownerId: owner === "none" ? null : owner })} placeholder="No owner" options={owners} /> : t.ownerName}
            </Row>
            <Row label="Category">{[label.category, label.subcategory].filter(Boolean).join(", ")}</Row>
            <Row label="Customer">
              <ConsoleLink to={`/app/staff/customers/${t.customerId}`} className="underline-offset-4 hover:underline">
                {t.customerName}
              </ConsoleLink>
            </Row>
            <Row label="Phone">{t.customerPhone ? <a href={`tel:${t.customerPhone}`} className="font-mono">{t.customerPhone}</a> : null}</Row>
            <Row label="Email">{t.customerEmail ?? (t.hasEmail ? "On file" : "None, so no emails are sent")}</Row>
            <Row label="Order">
              {t.orderId ? (
                <ConsoleLink to={`/app/staff/orders/${t.orderId}`} className="underline-offset-4 hover:underline">
                  Open order
                </ConsoleLink>
              ) : null}
            </Row>
            <Row label="Opened">{when.format(t.createdAt)}</Row>
            <Row label="Rating">
              {t.rating != null ? (
                <div className="flex flex-col gap-1">
                  <span className="flex items-center gap-1.5">
                    <Stars rating={t.rating} className="size-4" />
                    <span aria-hidden className="text-xs text-muted-foreground">({t.rating}/5)</span>
                  </span>
                  {t.ratingNote ? <p className="whitespace-pre-wrap text-muted-foreground">{t.ratingNote}</p> : null}
                </div>
              ) : null}
            </Row>
          </dl>
        </section>
        <Conversation key={t.id} ticket={t} canUpdate={data.canUpdate} />
      </div>
    </>
  );
}

import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { Choice } from "../../../../components/customers/forms";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { CATEGORY_LABEL, type Category, isDone, type MessageKind, PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, STATUSES, SUBCATEGORIES, type UpdateTicketInput } from "../../../../lib/tickets/schemas";
import type { TicketDetail, TicketMessageRow } from "../../../../lib/tickets/service";
import { addMessageFn, ticketFn, updateTicketFn } from "../../../../lib/tickets/tickets.fns";

export const Route = createFileRoute("/app/staff/tickets/$id")({
  loader: ({ params }) => ticketFn({ data: { id: params.id } }),
  pendingComponent: () => <ListSkeleton />,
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

function Message({ m, customer }: { m: TicketMessageRow; customer: string }) {
  if (m.authorType === "system")
    return (
      <li className="text-center text-xs text-muted-foreground">
        {m.body} · {m.authorName} · {when.format(m.createdAt)}
      </li>
    );
  const who = m.authorType === "customer" ? customer : (m.authorName ?? "Staff");
  return (
    <li className={`grid max-w-[85%] gap-1 rounded-lg border p-3 text-sm ${m.authorType === "customer" ? "justify-self-start" : "justify-self-end bg-muted"} ${m.internal ? "border-dashed" : ""}`}>
      <span className="text-xs text-muted-foreground">
        {who}
        {m.internal ? " · Internal note" : ""} · {when.format(m.createdAt)}
      </span>
      <span className="whitespace-pre-wrap break-words">{m.body}</span>
    </li>
  );
}

function ReplyForm({ ticket }: { ticket: TicketDetail }) {
  const router = useRouter();
  const done = isDone(ticket.status);
  const [kind, setKind] = useState<MessageKind>(done ? "note" : "reply");
  // A reply typed before the ticket was closed stays a reply: it is held, never saved as a note.
  const blocked = done && kind !== "note";
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const current = KINDS.find((k) => k.kind === kind)!;
  const unsent = kind === "reply" && !ticket.hasEmail;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    let saved = false;
    await runAction(
      async () => {
        const res = await addMessageFn({ data: { id: ticket.id, kind, body } });
        saved = res.ok;
        return res;
      },
      kind === "reply" && !unsent ? "Reply sent" : "Saved",
      () => router.invalidate(),
      errorText,
    );
    // A refused or failed message stays in the box.
    if (saved) setBody("");
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="grid gap-2 border-t pt-3">
      {done ? <p className="text-sm text-muted-foreground">This ticket is {STATUS_LABEL[ticket.status].toLowerCase()}. Change its status to reply. You can still add a note.</p> : null}
      <div role="group" aria-label="Kind of message" className="flex flex-wrap gap-1">
        {KINDS.map((k) => (
          <Button key={k.kind} type="button" size="sm" variant={k.kind === kind ? "secondary" : "ghost"} aria-pressed={k.kind === kind} disabled={done && k.kind !== "note"} onClick={() => setKind(k.kind)}>
            {k.label}
          </Button>
        ))}
      </div>
      <Textarea aria-label={current.label} rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={current.placeholder} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{unsent ? `${ticket.customerName} has no email address, so this reply is saved but not sent.` : ""}</p>
        <Button type="submit" size="sm" disabled={pending || blocked || !body.trim()}>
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
  const sub = t.subcategory ? SUBCATEGORIES[t.category as Category]?.[t.subcategory] : null;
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
            <Row label="Category">{[CATEGORY_LABEL[t.category as Category] ?? t.category, sub].filter(Boolean).join(", ")}</Row>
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
          </dl>
        </section>
        <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">Conversation</h2>
          <ol className="grid gap-3">
            {t.messages.map((m) => (
              <Message key={m.id} m={m} customer={t.customerName} />
            ))}
          </ol>
          {/* Keyed, so a draft never follows to another ticket. */}
          {data.canUpdate ? <ReplyForm key={t.id} ticket={t} /> : null}
        </section>
      </div>
    </>
  );
}

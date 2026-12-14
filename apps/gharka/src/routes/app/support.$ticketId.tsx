import { type ChatMessage, ChatMessageList, PresenceDot, useMessageComposer } from "@foundry/design-system";
import { usePresence, useTyping } from "@foundry/realtime/client";
import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Textarea } from "@foundry/ui/textarea";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, Paperclip, SendHorizontal } from "lucide-react";
import { useEffect, useRef } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { IconTile } from "../../components/subscribe/icon-tile";
import { StatusPill, time, topicFor } from "../../components/subscribe/support/parts";
import { useMarkTicketSeen } from "../../components/subscribe/support/unread";
import { BubbleAttachments, FilePickerInput, PickedFiles } from "../../components/tickets/attachments";
import { composerAction, toAttachments, TOO_LARGE, withDayChips } from "../../components/tickets/chat";
import { useRefreshOn } from "../../components/tickets/live";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myTicketFn, replyTicketFormFn } from "../../lib/subscribe/me.fns";
import type { MyTicketDetail } from "../../lib/tickets/customer";

export const Route = createFileRoute("/app/support/$ticketId")({
  loader: async ({ params }) => {
    const [me, ticket, urls] = await Promise.all([meFn(), myTicketFn({ data: { id: params.ticketId } }), getSiteUrls()]);
    return { me, ticket, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: TicketPage,
});

const WHY = {
  ticket_closed: "This request is resolved. Start a new one.",
  not_found: "We could not find this request.",
  invalid: "Write a message or attach an image first.",
  ticket_changed: "It just changed. Try again.",
  signed_out: "Sign in again to reply.",
  too_many_files: "Attach up to 4 images",
  too_big: "Each image must be 5 MB or smaller",
  bad_type: "Only PNG, JPEG, WebP or GIF images are allowed",
  "Request too large": TOO_LARGE,
  "Length required": TOO_LARGE,
};
const BANNER = {
  open: "We have your message and will reply here.",
  answered: "We replied. Write back if you need more.",
  resolved: "This chat is completed.",
};

function Bubble({ message: m, mine }: { message: ChatMessage; mine: boolean }) {
  return (
    <div className={cn("flex max-w-[85%] flex-col gap-1 rounded-3xl px-4 py-2.5 sm:max-w-[70%]", mine ? "self-end rounded-br-md bg-brand text-brand-foreground" : "self-start rounded-bl-md bg-card shadow-card")}>
      <span className="sr-only">{mine ? "You: " : "Gharka: "}</span>
      {m.body ? <p className="type-body whitespace-pre-wrap break-words">{m.body}</p> : null}
      <BubbleAttachments attachments={m.attachments} spaced={Boolean(m.body)} linkClassName="rounded-xl" imgClassName={cn("rounded-xl", mine ? "border-brand-foreground/25" : "border-border")} />
      <span className={cn("self-end type-caption", mine ? "text-brand-foreground/80" : "text-muted-foreground")}>{m.meta}</span>
    </div>
  );
}

function DayChip({ message }: { message: ChatMessage }) {
  return <p className="self-center rounded-full bg-muted px-3 py-1 type-caption font-semibold text-muted-foreground">{message.body}</p>;
}

const UI = { Bubble, System: DayChip };

function Thread({ ticket }: { ticket: MyTicketDetail }) {
  const router = useRouter();
  const channel = `ticket:${ticket.id}`;
  useRefreshOn(channel);
  useMarkTicketSeen(ticket.id, ticket.messages.reduce((n, m) => Math.max(n, m.createdAt), 0));
  const typing = useTyping(channel, "staff");
  const online = usePresence(channel, "staff");
  const composer = useMessageComposer({
    typing,
    action: composerAction(async (form) => {
      form.set("id", ticket.id);
      const res = await replyTicketFormFn({ data: form });
      // A refusal means the ticket moved on; show where it stands now.
      if (!res.ok) void router.invalidate();
      return res;
    }, WHY),
  });
  const end = useRef<HTMLDivElement>(null);
  const last = ticket.messages.at(-1)?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [last]);

  return (
    <>
      <PresenceDot online={online} label="Gharka" />
      <div role="log" aria-label="Messages">
        <ChatMessageList
          className="flex flex-col gap-2 space-y-0"
          ui={UI}
          messages={withDayChips(ticket.messages, (m) => ({
            id: m.id,
            kind: m.mine ? "mine" : "theirs",
            body: m.body,
            meta: time(m.createdAt),
            attachments: toAttachments(m.id, m.attachments),
          }))}
        />
      </div>
      {composer.peerTyping ? (
        <p role="status" className="type-caption text-muted-foreground">
          Gharka is typing...
        </p>
      ) : null}
      <div ref={end} className="scroll-mb-32" />
      {ticket.canReply ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            composer.submit();
          }}
          className="flex flex-col gap-2"
        >
          <FilePickerInput inputRef={composer.inputRef} onPick={composer.addFiles} />
          <PickedFiles files={composer.files} pending={composer.pending} onRemove={composer.removeFile} />
          <div className="flex items-end gap-2">
            <Button type="button" variant="outline" className="size-12 shrink-0 rounded-full bg-card p-0" disabled={composer.pending} aria-label="Attach images" onClick={() => composer.inputRef.current?.click()}>
              <Paperclip aria-hidden className="size-5" />
            </Button>
            <Textarea aria-label="Your reply" placeholder="Write a message" value={composer.body} maxLength={4000} rows={1} onChange={(e) => composer.onBodyChange(e.target.value)} className="min-h-12 min-w-0 flex-1 rounded-3xl bg-card px-4" />
            <Button type="submit" className="size-12 shrink-0 rounded-full p-0" disabled={composer.pending || (!composer.body.trim() && composer.files.length === 0)} aria-label={composer.pending ? "Sending" : "Send"}>
              <SendHorizontal aria-hidden className="size-5" />
            </Button>
          </div>
          {composer.error ? (
            <p role="alert" className="type-caption text-destructive">
              {composer.error}
            </p>
          ) : null}
        </form>
      ) : (
        <p className={cn(CARD, "px-5 py-4 type-body-s text-muted-foreground")}>Need more help? Start a new ticket from Support.</p>
      )}
    </>
  );
}

function TicketPage() {
  const { me, ticket, publicUrl } = Route.useLoaderData();
  const topic = topicFor(ticket?.topic ?? "");

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="support">
      <main data-page="app-ticket" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          <Link to="/app/support" search={{ order: undefined }} className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 self-start rounded-full px-0 text-brand")}>
            <ChevronLeft aria-hidden className="size-5" />
            Support
          </Link>
          {ticket ? (
            <>
              <h1 className="type-h3 font-bold break-words">{ticket.subject}</h1>
              <div className="flex items-center gap-3">
                <IconTile Icon={topic.Icon} tint={topic.tint} />
                <p className="min-w-0 flex-1 type-body-s font-semibold">
                  {ticket.category}
                  {ticket.subcategory ? <span className="font-normal text-muted-foreground">, {ticket.subcategory}</span> : null}
                </p>
                <StatusPill status={ticket.status} />
              </div>
              <p className="rounded-2xl bg-muted px-4 py-3 type-body-s text-muted-foreground">{BANNER[ticket.status]}</p>
              <Thread key={ticket.id} ticket={ticket} />
            </>
          ) : (
            <div className={cn(CARD, "p-6 sm:p-10")}>
              <p className="type-body text-muted-foreground">We could not find this request.</p>
            </div>
          )}
        </div>
      </main>
    </CustomerShell>
  );
}

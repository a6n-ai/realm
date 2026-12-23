import { type ChatMessage, ChatMessageList, PresenceDot, useMessageComposer } from "@foundry/design-system";
import { usePresence, useTyping } from "@foundry/realtime/client";
import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, Paperclip, SendHorizontal, Star } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { IconTile } from "../../components/subscribe/icon-tile";
import { SupportHours } from "../../components/subscribe/support/hours";
import { StatusPill, time, topicFor } from "../../components/subscribe/support/parts";
import { useMarkTicketSeen } from "../../components/subscribe/support/unread";
import { BubbleAttachments, FilePickerInput, PickedFiles } from "../../components/tickets/attachments";
import { composerAction, removePick, thumbnailOrExplain, toAttachments, TOO_LARGE, withDayChips } from "../../components/tickets/chat";
import { useRefreshOn } from "../../components/tickets/live";
import { STAR_ON, Stars } from "../../components/tickets/stars";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myTicketFn, rateTicketFn, replyTicketFormFn } from "../../lib/subscribe/me.fns";
import type { MyTicketDetail } from "../../lib/tickets/customer";
import { TicketPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/support/$ticketId")({
  loader: async ({ params }) => {
    const [me, { ticket, hours }, urls] = await Promise.all([meFn(), myTicketFn({ data: { id: params.ticketId } }), getSiteUrls()]);
    return { me, ticket, hours, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: TicketPending,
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
const RATING_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];
const RATE_WHY: Record<string, string> = {
  not_done: "This chat is open again, so it cannot be rated right now.",
  not_found: "We could not find this request.",
  signed_out: "Sign in again to rate this chat.",
};

function RateChat({ ticket }: { ticket: MyTicketDetail }) {
  const router = useRouter();
  const noteId = useId();
  const starRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [editing, setEditing] = useState(ticket.rating == null);
  const [stars, setStars] = useState(ticket.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState(ticket.ratingNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const shown = hover || stars;

  const openEdit = () => {
    setStars(ticket.rating ?? 0);
    setText(ticket.ratingNote ?? "");
    setError(null);
    setEditing(true);
  };

  if (!editing && ticket.rating != null) {
    return (
      <section aria-label="Your rating" className={cn(CARD, "flex flex-col gap-2 p-5")}>
        <p className="type-body font-semibold">Thanks for rating this chat</p>
        <p className="flex items-center gap-2">
          <Stars rating={ticket.rating} className="size-5" />
          <span className="type-caption text-muted-foreground">{RATING_WORDS[ticket.rating]}</span>
        </p>
        {ticket.ratingNote ? <p className="type-body-s whitespace-pre-wrap break-words text-muted-foreground">“{ticket.ratingNote}”</p> : null}
        <div className="pt-1">
          <Button type="button" variant="ghost" className="min-h-11 rounded-full px-4" onClick={openEdit}>
            Change rating
          </Button>
        </div>
      </section>
    );
  }

  const select = (n: number) => {
    setStars(n);
    setError(null);
  };

  const onStarKeyDown = (e: KeyboardEvent<HTMLButtonElement>, n: number) => {
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = n < 5 ? n + 1 : 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = n > 1 ? n - 1 : 5;
    else if (e.key === "Home") next = 1;
    else if (e.key === "End") next = 5;
    if (next == null) return;
    e.preventDefault();
    setHover(0);
    select(next);
    starRefs.current[next - 1]?.focus();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (stars < 1 || stars > 5) {
      setError("Pick 1 to 5 stars.");
      return;
    }
    setError(null);
    setPending(true);
    try {
      const res = await rateTicketFn({ data: { id: ticket.id, rating: stars, note: text } });
      if (!res.ok) {
        setError(RATE_WHY[res.code] ?? "Could not save your rating. Try again.");
        return;
      }
      await router.invalidate();
      setEditing(false);
    } catch {
      setError("Could not save your rating. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(CARD, "flex flex-col gap-3 p-5")}>
      <div>
        <p className="type-body font-semibold">How did we do?</p>
        <p className="type-body-s text-muted-foreground">Rate this chat. It helps us get better.</p>
      </div>
      <div role="radiogroup" aria-label="Rating" className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            ref={(el) => {
              starRefs.current[n - 1] = el;
            }}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${RATING_WORDS[n]}`}
            tabIndex={(stars || 1) === n ? 0 : -1}
            disabled={pending}
            onClick={() => select(n)}
            onKeyDown={(e) => onStarKeyDown(e, n)}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHover(n)}
            onFocus={() => setHover(0)}
            className="grid size-11 place-items-center rounded-full transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 [touch-action:manipulation]"
          >
            <Star aria-hidden className={cn("size-7 transition-colors", n <= shown ? STAR_ON : "text-muted-foreground")} />
          </button>
        ))}
        <span className="ml-2 type-body-s font-semibold text-foreground" aria-live="polite">
          {shown ? RATING_WORDS[shown] : ""}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={noteId} className="type-label font-medium">
          Anything to add? (optional)
        </Label>
        <Textarea
          id={noteId}
          value={text}
          maxLength={500}
          rows={2}
          disabled={pending}
          onChange={(e) => setText(e.target.value)}
          placeholder="What went well, or what we could do better"
          className="rounded-xl bg-card"
        />
      </div>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" className="min-h-11 rounded-full px-6" disabled={pending}>
          {pending ? "Sending" : "Send rating"}
        </Button>
        {ticket.rating != null ? (
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="min-h-11 rounded-full px-5"
            disabled={pending}
            onClick={() => {
              setStars(ticket.rating ?? 0);
              setText(ticket.ratingNote ?? "");
              setError(null);
              setEditing(false);
            }}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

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
    makeThumbnail: thumbnailOrExplain,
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
      {ticket.canReply ? null : <div ref={end} className="scroll-mb-32" />}
      {ticket.canReply ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            composer.submit();
          }}
          className="flex flex-col gap-2"
        >
          <FilePickerInput inputRef={composer.inputRef} onPick={composer.addFiles} />
          <PickedFiles files={composer.files} pending={composer.pending} onRemove={(i) => removePick(composer, i)} />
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
          {/* Under the composer, so the load scroll keeps all of it above the phone tab bar. */}
          <div ref={end} className="-mt-2 scroll-mb-[calc(var(--tabbar-h,4rem)+1.5rem+env(safe-area-inset-bottom))] md:scroll-mb-16" />
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          {ticket.canRate ? <RateChat ticket={ticket} /> : null}
          <p className={cn(CARD, "px-5 py-4 type-body-s text-muted-foreground")}>Need more help? Start a new ticket from Support.</p>
        </div>
      )}
    </>
  );
}

function TicketPage() {
  const { me, ticket, hours, publicUrl } = Route.useLoaderData();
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
              <SupportHours hours={hours} compact />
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

import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Textarea } from "@foundry/ui/textarea";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, SendHorizontal } from "lucide-react";
import { type FormEvent, Fragment, useEffect, useRef, useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { IconTile } from "../../components/subscribe/icon-tile";
import { day, StatusPill, time, topicFor } from "../../components/subscribe/support/parts";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myTicketFn, replyTicketFn } from "../../lib/subscribe/me.fns";

export const Route = createFileRoute("/app/support/$ticketId")({
  loader: async ({ params }) => {
    const [me, ticket, urls] = await Promise.all([meFn(), myTicketFn({ data: { id: params.ticketId } }), getSiteUrls()]);
    return { me, ticket, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: TicketPage,
});

const WHY = { ticket_closed: "This request is resolved. Start a new one.", not_found: "We could not find this request.", invalid: "Write a message first.", ticket_changed: "It just changed. Try again.", signed_out: "Sign in again to reply." };
const BANNER = {
  open: "We have your message and will reply here.",
  answered: "We replied. Write back if you need more.",
  resolved: "This chat is completed.",
};

function TicketPage() {
  const { me, ticket, publicUrl } = Route.useLoaderData();
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const last = ticket?.messages.at(-1)?.id;
  const topic = topicFor(ticket?.topic ?? "");

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [last]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ticket || !body.trim()) return;
    setError(null);
    setPending(true);
    try {
      const res = await replyTicketFn({ data: { id: ticket.id, body } });
      if (res.ok) setBody("");
      else setError(WHY[res.code]);
      await router.invalidate();
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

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
              <ul className="flex flex-col gap-2">
                {ticket.messages.map((m, i) => {
                  const date = day(m.createdAt);
                  const before = ticket.messages[i - 1];
                  return (
                    <Fragment key={m.id}>
                      {before && day(before.createdAt) === date ? null : (
                        <li className="self-center rounded-full bg-muted px-3 py-1 type-caption font-semibold text-muted-foreground">{date}</li>
                      )}
                      <li className={cn("flex max-w-[85%] flex-col gap-1 rounded-3xl px-4 py-2.5 sm:max-w-[70%]", m.mine ? "self-end rounded-br-md bg-brand text-brand-foreground" : "self-start rounded-bl-md bg-card shadow-card")}>
                        <p className="type-body whitespace-pre-wrap break-words">
                          <span className="sr-only">{m.mine ? "You: " : "Gharka: "}</span>
                          {m.body}
                        </p>
                        <span className={cn("self-end type-caption", m.mine ? "text-brand-foreground/80" : "text-muted-foreground")}>{time(m.createdAt)}</span>
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
              <div ref={end} className="scroll-mb-32" />
              {ticket.canReply ? (
                <form onSubmit={send} className="flex flex-col gap-2">
                  <div className="flex items-end gap-2">
                    <Textarea aria-label="Your reply" placeholder="Write a message" value={body} maxLength={4000} rows={1} onChange={(e) => setBody(e.target.value)} className="min-h-12 min-w-0 flex-1 rounded-3xl bg-card px-4" />
                    <Button type="submit" className="size-12 shrink-0 rounded-full p-0" disabled={pending || !body.trim()} aria-label={pending ? "Sending" : "Send"}>
                      <SendHorizontal aria-hidden className="size-5" />
                    </Button>
                  </div>
                  {error ? (
                    <p role="alert" className="type-caption text-destructive">
                      {error}
                    </p>
                  ) : null}
                </form>
              ) : (
                <p className={cn(CARD, "px-5 py-4 type-body-s text-muted-foreground")}>Need more help? Start a new ticket from Support.</p>
              )}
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

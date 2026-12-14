import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Textarea } from "@foundry/ui/textarea";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myTicketFn, replyTicketFn } from "../../lib/subscribe/me.fns";
import { STATUS_TEXT } from "./support.index";

export const Route = createFileRoute("/app/support/$ticketId")({
  loader: async ({ params }) => {
    const [me, ticket, urls] = await Promise.all([meFn(), myTicketFn({ data: { id: params.ticketId } }), getSiteUrls()]);
    return { me, ticket, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: TicketPage,
});

const WHY = { ticket_closed: "This request is resolved. Start a new one.", not_found: "We could not find this request.", invalid: "Write a message first.", ticket_changed: "It just changed. Try again.", signed_out: "Sign in again to reply." };
const when = (ms: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }).format(ms);

function TicketPage() {
  const { me, ticket, publicUrl } = Route.useLoaderData();
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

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
        <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Link to="/app/support" search={{ order: undefined }} className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 self-start rounded-full px-0")}>
              Support
            </Link>
            <h1 className="type-h2 font-bold">{ticket ? ticket.subject : "Support"}</h1>
            {ticket ? <p className="type-body-s text-muted-foreground">{ticket.category}, {STATUS_TEXT[ticket.status]}</p> : null}
          </div>
          {ticket ? (
            <>
              <ul className="flex flex-col gap-3">
                {ticket.messages.map((m) => (
                  <li key={m.id} className={cn(CARD, "flex flex-col gap-1 px-5 py-4", m.mine ? "ml-8" : "mr-8")}>
                    <span className="type-caption text-muted-foreground">
                      {m.mine ? "You" : "Gharka"}, {when(m.createdAt)}
                    </span>
                    <p className="type-body whitespace-pre-wrap">{m.body}</p>
                  </li>
                ))}
              </ul>
              {ticket.canReply ? (
                <form onSubmit={send} className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1.5 type-label font-medium">
                    Your reply
                    <Textarea value={body} maxLength={4000} rows={3} onChange={(e) => setBody(e.target.value)} className="rounded-xl bg-card" />
                  </label>
                  {error ? (
                    <p role="alert" className="type-caption text-destructive">
                      {error}
                    </p>
                  ) : null}
                  <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending || !body.trim()}>
                    {pending ? "Sending" : "Send"}
                  </Button>
                </form>
              ) : (
                <p className="type-body-s text-muted-foreground">This request is resolved. If it is not, start a new one.</p>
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

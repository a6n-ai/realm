import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ChevronRight, MessageCircle, MessageSquarePlus, MessagesSquare } from "lucide-react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { IconTile } from "../../components/subscribe/icon-tile";
import { SupportHours } from "../../components/subscribe/support/hours";
import { NewTicketForm } from "../../components/subscribe/support/new-ticket-form";
import { day, StatusPill, TOPICS, topicFor } from "../../components/subscribe/support/parts";
import { getShell } from "../../lib/auth/shell.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myTicketsFn, supportCategoriesFn } from "../../lib/subscribe/me.fns";
import type { MyTicket } from "../../lib/tickets/customer";
import { useSheetSide } from "../../components/subscribe/use-sheet";
import { SupportPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/support/")({
  validateSearch: (s: Record<string, unknown>): { order: string | undefined; ticket?: "new"; category?: string } => ({
    order: typeof s.order === "string" ? s.order : undefined,
    ticket: s.ticket === "new" ? "new" : undefined,
    category: typeof s.category === "string" ? s.category.slice(0, 40) : undefined,
  }),
  loader: async ({ location }) => {
    const [shell, me, { tickets, hours }, urls, categories] = await Promise.all([getShell(), meFn(), myTicketsFn(), getSiteUrls(), supportCategoriesFn()]);
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: location.href } });
    if (me.state !== "ok") throw redirect({ to: "/app/home" });
    return { me, tickets, hours, categories, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: SupportPending,
  component: SupportPage,
});

const STEPS = [
  { Icon: MessageSquarePlus, tint: "blue", title: "Pick a topic", body: "Choose what it's about, or tap New ticket." },
  { Icon: MessageCircle, tint: "plum", title: "Tell us what happened", body: "Add the plan if it is about one." },
  { Icon: MessagesSquare, tint: "green", title: "We reply right here", body: "Your chat stays on this page, with every reply." },
] as const;

function SupportPage() {
  const side = useSheetSide();
  const { me, tickets, hours, categories, publicUrl } = Route.useLoaderData();
  const { order, ticket, category } = Route.useSearch();
  const navigate = useNavigate();
  // A plan's "ask about this" link opens the form with that plan picked.
  const open = ticket === "new" || Boolean(order);

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="support">
      <main data-page="app-support" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="type-h2 font-bold">How can we help?</h1>
              <p className="type-body-s text-muted-foreground">Pick a topic or start a new ticket. We reply right here.</p>
            </div>
            <Button size="lg" className="h-12 rounded-full px-6 max-sm:w-full" onClick={() => navigate({ to: "/app/support", search: { order: undefined, ticket: "new" } })}>
              New ticket
            </Button>
          </div>

          <SupportHours hours={hours} />

          <section aria-labelledby="support-topics" className="flex flex-col gap-3">
            <h2 id="support-topics" className="type-h4 font-semibold">Help with</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {TOPICS.filter((t) => categories.some((c) => c.key === t.category)).map((t) => (
                <li key={t.category}>
                  <Link to="/app/support" search={{ order: undefined, ticket: "new", category: t.category }} resetScroll={false} className={cn(CARD, "flex h-full min-h-14 items-center gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:outline-ring")}>
                    <IconTile Icon={t.Icon} tint={t.tint} />
                    <span className="min-w-0 truncate type-body-s font-semibold">{t.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {tickets.length === 0 ? (
            <div className={cn(CARD, "flex flex-col items-center gap-2 px-5 py-8 text-center")}>
              <IconTile Icon={MessageCircle} tint="gray" />
              <h2 className="type-body font-semibold">No chats yet</h2>
              <p className="type-body-s text-muted-foreground">Pick a topic above or tap New ticket, and we&apos;ll reply here.</p>
            </div>
          ) : (
            <>
              <Tickets title="Current chats" empty="Nothing open right now." tickets={tickets.filter((t) => t.status !== "resolved")} />
              <Tickets title="History" empty="No past chats yet." tickets={tickets.filter((t) => t.status === "resolved")} />
            </>
          )}

          <section aria-labelledby="support-how" className="flex flex-col gap-3">
            <h2 id="support-how" className="type-h4 font-semibold">How support works</h2>
            <ol className={cn(CARD, "flex flex-col gap-4 p-5")}>
              {STEPS.map((s) => (
                <li key={s.title} className="flex items-center gap-3">
                  <IconTile Icon={s.Icon} tint={s.tint} />
                  <span className="min-w-0">
                    <span className="block type-body font-semibold">{s.title}</span>
                    <span className="block type-caption text-muted-foreground">{s.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </main>

      <Sheet side={side} open={open} onOpenChange={(next) => !next && navigate({ to: "/app/support", search: { order: undefined }, replace: true, resetScroll: false })}>
        <SheetContent className="max-h-[90dvh] overflow-y-auto">
          <div className="mx-auto flex w-full max-w-lg flex-col gap-4 p-5">
            <SheetTitle>{order ? "Ask about this plan" : "New ticket"}</SheetTitle>
            {open ? <NewTicketForm plans={me.state === "ok" ? me.plans : []} defaultOrderId={order} categories={categories} defaultCategory={categories.some((c) => c.key === category) ? category : undefined} /> : null}
          </div>
        </SheetContent>
      </Sheet>
    </CustomerShell>
  );
}

function Tickets({ title, empty, tickets }: { title: string; empty: string; tickets: MyTicket[] }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="type-h4 font-semibold">{title}</h2>
      {tickets.length === 0 ? (
        <p className={cn(CARD, "px-5 py-4 type-body-s text-muted-foreground")}>{empty}</p>
      ) : (
        <ul className={cn(CARD, "divide-y divide-border overflow-hidden")}>
          {tickets.map((t) => {
            const topic = topicFor(t.topic);
            return (
              <li key={t.id}>
                <Link to="/app/support/$ticketId" params={{ ticketId: t.id }} className="flex min-h-14 items-center gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted">
                  <IconTile Icon={topic.Icon} tint={topic.tint} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate type-body font-semibold">{t.subject}</span>
                    <span className="block truncate type-caption text-muted-foreground">
                      {t.category}, {day(t.lastMessageAt)}
                    </span>
                    <span className="mt-1 inline-block">
                      <StatusPill status={t.status} />
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

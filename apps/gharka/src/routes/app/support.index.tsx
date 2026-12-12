import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Textarea } from "@foundry/ui/textarea";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { Field } from "../../components/subscribe/field";
import { PageHeader } from "../../components/subscribe/page-header";
import { getSiteUrls } from "../../lib/site.fns";
import { myTicketsFn, openTicketFn } from "../../lib/subscribe/me.fns";
import { CATEGORIES, CATEGORY_LABEL } from "../../lib/tickets/schemas";

export const Route = createFileRoute("/app/support/")({
  validateSearch: (s: Record<string, unknown>) => ({ order: typeof s.order === "string" ? s.order : undefined }),
  loader: async () => {
    const [tickets, urls] = await Promise.all([myTicketsFn(), getSiteUrls()]);
    return { tickets, ...urls };
  },
  head: () => ({ meta: [{ title: "Support - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: SupportPage,
});

export const STATUS_TEXT = { open: "We are looking", answered: "Answered, your turn", resolved: "Resolved" } as const;
const ERRORS = {
  too_many: "You have 10 open requests. Wait for a reply or add to one of them.",
  invalid: "We could not attach that plan. Remove it and try again.",
  signed_out: "Your session ended. Reload the page and sign in again.",
};

function SupportPage() {
  const { tickets, publicUrl, appUrl } = Route.useLoaderData();
  const { order } = Route.useSearch();
  const navigate = useNavigate();
  const [v, setV] = useState({ subject: "", category: "general", body: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!v.subject.trim() || !v.body.trim()) return setError("Add a short title and what happened.");
    setPending(true);
    try {
      const res = await openTicketFn({ data: { ...v, category: v.category as (typeof CATEGORIES)[number], orderId: order } });
      if (res.ok) return await navigate({ to: "/app/support/$ticketId", params: { ticketId: res.id } });
      setError(ERRORS[res.code]);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHeader publicUrl={publicUrl} appUrl={appUrl} />
      <main data-page="app-support" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Link to="/app/home" className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 self-start rounded-full px-0")}>
              My plan
            </Link>
            <h1 className="type-h2 font-bold">Support</h1>
          </div>
          <form onSubmit={submit} noValidate className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
            <h2 className="type-h4 font-semibold">{order ? "Ask about this plan" : "New request"}</h2>
            <label className="flex flex-col gap-1.5 type-label font-medium">
              What is it about
              <select value={v.category} onChange={(e) => setV((n) => ({ ...n, category: e.target.value }))} className="h-11 rounded-xl border border-input bg-card px-3 type-body focus-visible:outline-2 focus-visible:outline-ring">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Title" maxLength={160} value={v.subject} onChange={(e) => setV((n) => ({ ...n, subject: e.target.value }))} />
            <label className="flex flex-col gap-1.5 type-label font-medium">
              What happened
              <Textarea value={v.body} maxLength={4000} rows={4} onChange={(e) => setV((n) => ({ ...n, body: e.target.value }))} className="rounded-xl bg-card" />
            </label>
            {error ? (
              <p role="alert" className="type-caption text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending}>
              {pending ? "Sending" : "Send"}
            </Button>
          </form>
          {tickets.length ? (
            <ul className="flex flex-col gap-2">
              {tickets.map((t) => (
                <li key={t.id}>
                  <Link to="/app/support/$ticketId" params={{ ticketId: t.id }} className={cn(CARD, "flex min-h-14 flex-col gap-0.5 px-5 py-3")}>
                    <span className="type-body font-medium">{t.subject}</span>
                    <span className="type-caption text-muted-foreground">
                      {t.category}, {STATUS_TEXT[t.status]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </main>
    </>
  );
}

import { Button } from "@foundry/ui/button";
import { Textarea } from "@foundry/ui/textarea";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import type { MyPlan } from "../../../lib/subscribe/customer";
import { openTicketFn, type supportCategoriesFn } from "../../../lib/subscribe/me.fns";
import { Field } from "../field";

export type SupportCategory = Awaited<ReturnType<typeof supportCategoriesFn>>[number];

const ERRORS = {
  too_many: "You have 10 open requests. Wait for a reply or add to one of them.",
  invalid: "We could not file that. Check the plan and category, then try again.",
  signed_out: "Your session ended. Reload the page and sign in again.",
};

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 type-label font-medium">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 type-body focus-visible:outline-2 focus-visible:outline-ring">
        {children}
      </select>
    </label>
  );
}

export function NewTicketForm({ plans, categories, defaultOrderId, defaultCategory }: { plans: MyPlan[]; categories: SupportCategory[]; defaultOrderId?: string; defaultCategory?: string }) {
  const navigate = useNavigate();
  const [v, setV] = useState({
    subject: "",
    category: defaultCategory ?? "",
    subcategory: "",
    orderId: plans.some((p) => p.id === defaultOrderId) ? defaultOrderId! : "",
    body: "",
  });
  const subs = categories.find((c) => c.key === v.category)?.subcategories ?? [];
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = (patch: Partial<typeof v>) => {
    setError(null);
    setV((now) => ({ ...now, ...patch }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { category, subcategory, orderId } = v;
    if (!v.subject.trim()) return setError("Add a short title.");
    if (!category) return setError("Choose what it is about.");
    if (subs.length && !subcategory) return setError("Choose a sub-category.");
    if (!v.body.trim()) return setError("Tell us what happened.");
    setError(null);
    setPending(true);
    try {
      const res = await openTicketFn({ data: { subject: v.subject, body: v.body, category, subcategory: subcategory || undefined, orderId: orderId || undefined } });
      if (res.ok) return await navigate({ to: "/app/support/$ticketId", params: { ticketId: res.id } });
      setError(ERRORS[res.code]);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Title" maxLength={160} value={v.subject} onChange={(e) => set({ subject: e.target.value })} />
      <Select label="What is it about" value={v.category} onChange={(category) => set({ category, subcategory: "" })}>
        <option value="" disabled>
          Choose a category
        </option>
        {categories.map((c) => (
          <option key={c.key} value={c.key}>
            {c.name}
          </option>
        ))}
      </Select>
      {subs.length ? (
        <Select label="Sub-category" value={v.subcategory} onChange={(subcategory) => set({ subcategory })}>
          <option value="" disabled>
            Choose a sub-category
          </option>
          {subs.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </Select>
      ) : null}
      {plans.length ? (
        <Select label="Related plan (optional)" value={v.orderId} onChange={(orderId) => set({ orderId })}>
          <option value="">None</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.planName}, from {formatDay(fromIso(p.startDate))}
            </option>
          ))}
        </Select>
      ) : null}
      <label className="flex flex-col gap-1.5 type-label font-medium">
        What happened
        <Textarea value={v.body} maxLength={4000} rows={4} onChange={(e) => set({ body: e.target.value })} className="rounded-xl bg-card" />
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
  );
}

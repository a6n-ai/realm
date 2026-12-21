import { COMPOSER_LIMITS, useMessageComposer } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { Textarea } from "@foundry/ui/textarea";
import { useNavigate } from "@tanstack/react-router";
import { Paperclip } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import type { MyPlan } from "../../../lib/subscribe/customer";
import { openTicketFormFn, type supportCategoriesFn } from "../../../lib/subscribe/me.fns";
import { FilePickerInput, PickedFiles } from "../../tickets/attachments";
import { composerAction, removePick, thumbnailOrExplain, TOO_LARGE } from "../../tickets/chat";
import { Field } from "../field";

export type SupportCategory = Awaited<ReturnType<typeof supportCategoriesFn>>[number];

const ERRORS = {
  too_many: "You have 10 open requests. Wait for a reply or add to one of them.",
  too_many_files: "Attach up to 4 images",
  invalid: "We could not file that. Check the plan and category, then try again.",
  signed_out: "Your session ended. Reload the page and sign in again.",
  too_big: "Each image must be 5 MB or smaller",
  bad_type: "Only PNG, JPEG, WebP or GIF images are allowed",
  "Request too large": TOO_LARGE,
  "Length required": TOO_LARGE,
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
  });
  const subs = categories.find((c) => c.key === v.category)?.subcategories ?? [];
  const [formError, setFormError] = useState<string | null>(null);
  const set = (patch: Partial<typeof v>) => {
    setFormError(null);
    setV((now) => ({ ...now, ...patch }));
  };

  const composer = useMessageComposer({
    makeThumbnail: thumbnailOrExplain,
    action: composerAction(async (form) => {
      form.set("subject", v.subject);
      form.set("category", v.category);
      form.set("subcategory", v.subcategory);
      if (v.orderId) form.set("orderId", v.orderId);
      const res = await openTicketFormFn({ data: form });
      if (res.ok) await navigate({ to: "/app/support/$ticketId", params: { ticketId: res.id } });
      return res;
    }, ERRORS),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.subject.trim()) return setFormError("Add a short title.");
    if (!v.category) return setFormError("Choose what it is about.");
    if (subs.length && !v.subcategory) return setFormError("Choose a sub-category.");
    if (!composer.body.trim() && composer.files.length === 0) return setFormError("Tell us what happened.");
    setFormError(null);
    composer.submit();
  }

  const error = formError ?? composer.error;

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
        <Textarea
          value={composer.body}
          maxLength={4000}
          rows={4}
          onChange={(e) => {
            setFormError(null);
            composer.onBodyChange(e.target.value);
          }}
          className="rounded-xl bg-card"
        />
      </label>
      <div className="flex flex-col gap-2">
        <FilePickerInput
          inputRef={composer.inputRef}
          onPick={(files) => {
            setFormError(null);
            composer.addFiles(files);
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" className="h-11 rounded-full bg-card px-4" disabled={composer.pending} onClick={() => composer.inputRef.current?.click()}>
            <Paperclip aria-hidden className="size-4" />
            Attach images
          </Button>
          <span className="type-caption text-muted-foreground">Up to {COMPOSER_LIMITS.maxFiles}, 5 MB each</span>
        </div>
        <PickedFiles
          files={composer.files}
          pending={composer.pending}
          onRemove={(i) => {
            setFormError(null);
            removePick(composer, i);
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={composer.pending}>
        {composer.pending ? "Sending" : "Send"}
      </Button>
    </form>
  );
}

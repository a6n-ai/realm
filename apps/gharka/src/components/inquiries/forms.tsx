import { FormError } from "@foundry/ui/admin/form-error";
import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { createInquiryFn, setStageFn, updateInquiryFn } from "../../lib/inquiries/inquiries.fns";
import { LOST_REASONS, type Stage } from "../../lib/inquiries/schemas";
import type { InquiryDetail } from "../../lib/inquiries/service";
import { type LeadSource, pickable } from "../../lib/lead-sources/schemas";
import { Choice, Field } from "../customers/forms";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";

export const STAGE_LABEL: Record<Stage, string> = { new: "New", contacted: "Contacted", quoted: "Quoted", follow_up: "Follow up", converted: "Converted", lost: "Lost" };
export const LOST_LABEL: Record<(typeof LOST_REASONS)[number], string> = {
  price: "Price",
  area: "We don't deliver there",
  food: "Food or menu",
  timing: "Not now",
  no_response: "No response",
  other: "Other",
};

type Plan = { key: string; name: string; sizes: { key: string; name: string }[] };

function useSubmit(run: () => Promise<{ ok: boolean; code?: string; id?: string; reinquiry?: boolean }>, done: (res: { id?: string; reinquiry?: boolean }) => void) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await run();
      if (!res.ok) return setError(errorText(new Error(res.code)));
      await router.invalidate();
      done(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }
  return { submit, error, pending };
}

/** New lead, or edit one when `inquiry` is given. */
export function InquiryDialog({ inquiry, plans, sources, onClose, onSaved }: { inquiry?: InquiryDetail; plans: Plan[]; sources: LeadSource[]; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState({
    name: inquiry?.name ?? "",
    phone: inquiry?.phone ?? "",
    email: inquiry?.email ?? "",
    source: inquiry?.source ?? "",
    planInterest: inquiry?.planInterest ?? "",
    // A key that has left the list would fail validation and block every other edit.
    tierInterest: (inquiry?.tierInterestName && inquiry.tierInterest) || "",
    daysInterest: inquiry?.daysInterest ? String(inquiry.daysInterest) : "",
    preferredStart: inquiry?.preferredStart ?? "",
    notes: inquiry?.notes ?? "",
  });
  const payload = {
    ...f,
    source: f.source || undefined,
    planInterest: f.planInterest || undefined,
    tierInterest: f.tierInterest || undefined,
    daysInterest: f.daysInterest ? Number(f.daysInterest) : undefined,
  };
  const { submit, error, pending } = useSubmit(
    () => (inquiry ? updateInquiryFn({ data: { id: inquiry.id, ...payload } }) : createInquiryFn({ data: payload })),
    (res) => {
      toast.success(res.reinquiry ? "Already a lead: logged as a repeat inquiry" : inquiry ? "Lead updated" : "Lead added");
      onClose();
      if (res.id) onSaved?.(res.id);
    },
  );
  // The picked plan's sizes, or every size any plan sells.
  const sizesFor = (planKey: string) =>
    [...new Map(plans.filter((p) => !planKey || p.key === planKey).flatMap((p) => p.sizes).map((s) => [s.key, s.name]))].map(([value, label]) => ({ value, label }));
  const pickPlan = (planInterest: string) =>
    setF({ ...f, planInterest, tierInterest: sizesFor(planInterest).some((s) => s.value === f.tierInterest) ? f.tierInterest : "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={inquiry ? "Edit lead" : "New inquiry"} description="A name or a phone is enough to start.">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="inq-name" label="Name">
            <Input id="inq-name" autoFocus value={f.name} onChange={set("name")} />
          </Field>
          <Field id="inq-phone" label="Phone">
            <Input id="inq-phone" type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="050 123 4567" />
          </Field>
          <Field id="inq-email" label="Email (optional)">
            <Input id="inq-email" type="email" value={f.email} onChange={set("email")} />
          </Field>
          <Field id="inq-source" label="Source">
            <Choice id="inq-source" value={f.source} options={pickable(sources, inquiry?.source)} onChange={(source) => setF({ ...f, source })} placeholder="Pick one" />
          </Field>
          <Field id="inq-plan" label="Interested in">
            <Choice id="inq-plan" value={f.planInterest} options={plans.map((p) => ({ value: p.key, label: p.name }))} onChange={pickPlan} placeholder="Plan" />
          </Field>
          <Field id="inq-tier" label="Portion">
            <Choice id="inq-tier" value={f.tierInterest} options={sizesFor(f.planInterest)} onChange={(tierInterest) => setF({ ...f, tierInterest })} placeholder="Portion" />
          </Field>
          <Field id="inq-days" label="Days">
            <Input id="inq-days" type="number" inputMode="numeric" min={1} max={312} value={f.daysInterest} onChange={set("daysInterest")} placeholder="26" />
          </Field>
          <Field id="inq-start" label="Wants to start">
            <Input id="inq-start" type="date" value={f.preferredStart} onChange={set("preferredStart")} />
          </Field>
        </div>
        <Field id="inq-notes" label="Notes">
          <Textarea id="inq-notes" rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : inquiry ? "Save" : "Add lead"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}

/** Move a lead along: lost needs a reason; any open stage can carry a follow-up date. */
export function StageDialog({ inquiry, onClose }: { inquiry: InquiryDetail; onClose: () => void }) {
  const open = (["new", "contacted", "quoted", "follow_up", "lost"] as const).map((s) => ({ value: s, label: STAGE_LABEL[s] }));
  const [stage, setStage] = useState<Exclude<Stage, "converted">>(inquiry.stage === "converted" ? "follow_up" : inquiry.stage);
  const [reason, setReason] = useState<(typeof LOST_REASONS)[number] | "">("");
  const [followUp, setFollowUp] = useState("");
  const { submit, error, pending } = useSubmit(
    () => setStageFn({ data: { id: inquiry.id, stage, lostReason: reason || undefined, followUpOn: followUp || undefined } }),
    () => {
      toast.success(`Moved to ${STAGE_LABEL[stage]}`);
      onClose();
    },
  );
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Change stage">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="stg-stage" label="Stage">
          <Choice id="stg-stage" value={stage} options={open} onChange={setStage} placeholder="Stage" />
        </Field>
        {stage === "lost" ? (
          <Field id="stg-reason" label="Why">
            <Choice id="stg-reason" value={reason} options={LOST_REASONS.map((r) => ({ value: r, label: LOST_LABEL[r] }))} onChange={setReason} placeholder="Pick a reason" />
          </Field>
        ) : (
          <Field id="stg-follow" label="Follow up on (optional)">
            <Input id="stg-follow" type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </Field>
        )}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || (stage === "lost" && !reason)}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}

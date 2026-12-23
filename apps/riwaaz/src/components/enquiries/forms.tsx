import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useEffect, useState } from "react";
import { createEnquiryFn, setStageFn, updateEnquiryFn, assignEnquiryFn } from "../../lib/enquiries/enquiries.fns";
import { LOST_REASONS, type Stage } from "../../lib/enquiries/schemas";
import type { EnquiryDetail } from "../../lib/enquiries/service";
import { type LeadSource, pickable } from "../../lib/lead-sources/schemas";
import { leadSourcesFn } from "../../lib/lead-sources/lead-sources.fns";
import { Choice, Field } from "../page/fields";
import { FormDialog } from "../page/form-dialog";

export const STAGE_LABEL: Record<Stage, string> = { new: "New", contacted: "Contacted", quoted: "Quoted", won: "Won", lost: "Lost" };
export const LOST_LABEL: Record<(typeof LOST_REASONS)[number], string> = {
  price: "Price",
  timing: "Not now",
  no_response: "No response",
  went_elsewhere: "Went elsewhere",
  other: "Other",
};

/** New enquiry, or edit one when `enquiry` is given. */
export function EnquiryDialog({ enquiry, sources, onClose, onSaved }: { enquiry?: EnquiryDetail; sources: LeadSource[]; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState({ name: enquiry?.name ?? "", contact: enquiry?.contact ?? "", occasion: enquiry?.occasion ?? "", source: enquiry?.source ?? "", notes: enquiry?.notes ?? "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const payload = { ...f, source: f.source || undefined, notes: f.notes };
  return (
    <FormDialog<{ ok: true; id: string }>
      title={enquiry ? "Edit enquiry" : "New enquiry"}
      description="From a call, a message or a visit."
      label={enquiry ? "Save" : "Add enquiry"}
      run={() => (enquiry ? updateEnquiryFn({ data: { id: enquiry.id, ...payload } }) : createEnquiryFn({ data: payload }))}
      success={enquiry ? "Enquiry updated" : "Enquiry added"}
      done={(res) => {
        onClose();
        onSaved?.(res.id);
      }}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="enq-name" label="Name">
          <Input id="enq-name" autoFocus required value={f.name} onChange={set("name")} />
        </Field>
        <Field id="enq-contact" label="Phone or email">
          <Input id="enq-contact" required value={f.contact} onChange={set("contact")} />
        </Field>
      </div>
      <Field id="enq-occasion" label="Occasion">
        <Textarea id="enq-occasion" required rows={3} value={f.occasion} onChange={set("occasion")} placeholder="Wedding hampers for 40 guests, 12 Feb" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="enq-source" label="Source">
          <Choice id="enq-source" value={f.source} options={pickable(sources, enquiry?.source)} onChange={(source) => setF({ ...f, source })} placeholder="Pick one" />
        </Field>
      </div>
      <Field id="enq-notes" label="Notes">
        <Textarea id="enq-notes" rows={2} value={f.notes} onChange={set("notes")} />
      </Field>
    </FormDialog>
  );
}

/** Create New opens this from anywhere, so it fetches the sources itself; without access to them the server picks "other". */
export function NewEnquiryDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [sources, setSources] = useState<LeadSource[] | null>(null);
  useEffect(() => {
    leadSourcesFn().then((r) => setSources(r?.sources ?? []), () => setSources([]));
  }, []);
  if (!sources) return null;
  return <EnquiryDialog sources={sources} onClose={onClose} onSaved={onCreated} />;
}

/** Move an enquiry along: lost needs a reason; any open stage can carry a follow-up date. */
export function StageDialog({ enquiry, onClose }: { enquiry: EnquiryDetail; onClose: () => void }) {
  const [stage, setStage] = useState<Stage>(enquiry.stage);
  const [reason, setReason] = useState<(typeof LOST_REASONS)[number] | "">("");
  const [followUp, setFollowUp] = useState("");
  return (
    <FormDialog
      title="Change stage"
      run={() => setStageFn({ data: { id: enquiry.id, stage, lostReason: reason || undefined, followUpOn: followUp || undefined } })}
      success={`Moved to ${STAGE_LABEL[stage]}`}
      onClose={onClose}
    >
      <Field id="stg-stage" label="Stage">
        <Choice id="stg-stage" value={stage} options={(Object.keys(STAGE_LABEL) as Stage[]).map((s) => ({ value: s, label: STAGE_LABEL[s] }))} onChange={setStage} placeholder="Stage" />
      </Field>
      {stage === "lost" ? (
        <Field id="stg-reason" label="Why">
          <Choice id="stg-reason" value={reason} options={LOST_REASONS.map((r) => ({ value: r, label: LOST_LABEL[r] }))} onChange={setReason} placeholder="Pick a reason" />
        </Field>
      ) : stage === "won" ? null : (
        <Field id="stg-follow" label="Follow up on (optional)">
          <Input id="stg-follow" type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}

/** Who is working this enquiry. */
export function OwnerDialog({ enquiry, staff, onClose }: { enquiry: EnquiryDetail; staff: { id: string; name: string }[]; onClose: () => void }) {
  const [owner, setOwner] = useState(enquiry.ownerId ?? "");
  return (
    <FormDialog title="Change owner" run={() => assignEnquiryFn({ data: { id: enquiry.id, ownerId: owner || null } })} success="Owner updated" onClose={onClose}>
      <Field id="own-owner" label="Owner">
        <Choice id="own-owner" value={owner} options={[{ value: "", label: "Nobody" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} onChange={setOwner} placeholder="Nobody" />
      </Field>
    </FormDialog>
  );
}

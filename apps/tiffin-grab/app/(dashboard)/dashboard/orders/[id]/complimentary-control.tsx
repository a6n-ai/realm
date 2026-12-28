"use client";

import { useRouter } from "@/lib/web/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@foundry/ui/admin/button";
import { Label } from "@foundry/ui/admin/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { Switch } from "@foundry/ui/switch";
import { Textarea } from "@foundry/ui/admin/textarea";
import { ResponsiveDialog } from "@/components/ds";
import { unwrapAction } from "@/lib/actions/unwrap";
import { grantComplimentaryAction } from "./actions";
import { Input } from "@foundry/ui/admin/input";
import { showError } from "@foundry/ui/toast";

const dayName = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);
const NONE = "none";

export type MissedOption = { publicId: string; label: string };

export function ComplimentaryControl({
  orderId,
  ended,
  minDate,
  allowedDays,
  otherPlanEnd = null,
  missed = [],
  initialForId = null,
}: {
  orderId: string;
  /** The plan is over: a grant reopens it. */
  ended: boolean;
  minDate: string;
  allowedDays: string[];
  /** First free day after the customer's other running plans, when they have any. */
  otherPlanEnd?: string | null;
  /** This plan's past deliveries without a free tiffin yet, newest first. */
  missed?: MissedOption[];
  /** Opened from the Missed deliveries list: start open with that day picked. */
  initialForId?: string | null;
}) {
  const router = useRouter();
  const preset = initialForId && missed.some((m) => m.publicId === initialForId) ? initialForId : null;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preset && triggerRef.current?.offsetParent) setOpen(true);
  }, [preset]);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [forId, setForId] = useState(preset ?? NONE);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      try {
        await unwrapAction(grantComplimentaryAction(orderId, { date, note, notify, forDeliveryPublicId: forId === NONE ? null : forId }));
        setOpen(false);
        router.refresh();
      } catch (e) {
        showError(e instanceof Error ? e.message : "Couldn't add the complimentary tiffin");
      }
    });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) { setDate(""); setNote(""); setNotify(true); setForId(preset ?? NONE); }
      }}
      trigger={<Button ref={triggerRef} size="small" variant="secondary">Give free tiffin</Button>}
      title="Give a complimentary tiffin"
      description={ended
        ? "This plan is over. Adding a free tiffin reopens it until that day is delivered."
        : "One free tiffin on the day you pick. It is not billed."}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={pending || !date || date < minDate || !note.trim()} onClick={save}>{pending ? "Adding…" : "Add free tiffin"}</Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="comp-date">Delivery date</Label>
          <Input id="comp-date" type="date" min={minDate} value={date} onChange={(e) => setDate(e.target.value)} className="w-48" />
          <p className="text-muted-foreground text-xs">
            Earliest {minDate}{allowedDays.length ? ` · delivers on ${allowedDays.map(dayName).join(", ")}` : ""}
          </p>
          {otherPlanEnd && otherPlanEnd > minDate ? (
            <p className="text-muted-foreground text-xs text-pretty">
              This customer has another plan running until {otherPlanEnd}. Days inside it are refused; give the tiffin on that plan instead.
            </p>
          ) : null}
        </div>
        {missed.length > 0 && (
          <div className="grid gap-2">
            <Label htmlFor="comp-for">Missed delivery (optional)</Label>
            <Select value={forId} onValueChange={setForId}>
              <SelectTrigger id="comp-for" className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not for a specific delivery</SelectItem>
                {missed.map((m) => <SelectItem key={m.publicId} value={m.publicId}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">Links the free tiffin to the day the customer missed, so it shows in the activity log.</p>
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="comp-note">Reason (the customer sees this)</Label>
          <Textarea id="comp-note" maxLength={300} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sorry we missed your delivery on Oct 3." />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="comp-notify" checked={notify} onCheckedChange={setNotify} />
          <Label htmlFor="comp-notify">Email and notify the customer</Label>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

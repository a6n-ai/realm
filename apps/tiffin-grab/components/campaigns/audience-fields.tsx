"use client";

import type { AudienceProp, AudienceSlot } from "@relay/ui";
import { useState } from "react";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { GroupPicker, type PickedGroup } from "@/app/(dashboard)/dashboard/customer-groups/group-picker";
import { audienceValue, parseAudienceValue, type AudienceChoice, type Segment } from "@/lib/relay/audience-value";

type Kind = AudienceChoice["kind"];

const num = (raw: string): number | undefined => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n) ? n : undefined;
};

function Choice({ id, label, checked, disabled, onSelect }: { id: string; label: string; checked: boolean; disabled: boolean; onSelect: () => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <input id={id} type="radio" name="relay-audience-kind" className="size-4 accent-primary" checked={checked} disabled={disabled} onChange={onSelect} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

export function AudienceFields({ value, onChange, readOnly }: AudienceSlot) {
  const initial = parseAudienceValue(value);
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [group, setGroup] = useState<PickedGroup | null>(initial.kind === "group" ? { publicId: initial.groupId, name: "Saved group", memberCount: 0 } : null);
  const [segment, setSegment] = useState<Segment>(initial.kind === "segment" ? initial.segment : {});
  const [since, setSince] = useState(initial.kind === "segment" && initial.segment.lastOrderAfter ? new Date(initial.segment.lastOrderAfter).toISOString().slice(0, 10) : "");

  const pick = (next: Kind) => {
    setKind(next);
    onChange(audienceValue(next === "group" ? { kind: "group", groupId: group?.publicId ?? "" } : next === "segment" ? { kind: "segment", segment } : { kind: next } as AudienceChoice));
  };
  const edit = (patch: Segment) => {
    const next = { ...segment, ...patch };
    setSegment(next);
    onChange(audienceValue({ kind: "segment", segment: next }));
  };

  return (
    <div className="grid gap-3">
      <Choice id="relay-aud-active" label="Active customers" checked={kind === "active"} disabled={readOnly} onSelect={() => pick("active")} />
      <Choice id="relay-aud-group" label="A customer group" checked={kind === "group"} disabled={readOnly} onSelect={() => pick("group")} />
      {kind === "group" ? (
        <GroupPicker
          value={group}
          onChange={(g) => {
            setGroup(g);
            onChange(audienceValue({ kind: "group", groupId: g?.publicId ?? "" }));
          }}
        />
      ) : null}
      <Choice id="relay-aud-segment" label="A segment of customers" checked={kind === "segment"} disabled={readOnly} onSelect={() => pick("segment")} />
      {kind === "segment" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="relay-aud-min-orders">Minimum orders</Label>
            <Input id="relay-aud-min-orders" inputMode="numeric" placeholder="any" disabled={readOnly} defaultValue={segment.minOrderCount ?? ""} onChange={(e) => edit({ minOrderCount: num(e.target.value) })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="relay-aud-min-spend">Minimum total spend</Label>
            <Input id="relay-aud-min-spend" inputMode="decimal" placeholder="any" disabled={readOnly} defaultValue={segment.minTotalSpend ?? ""} onChange={(e) => edit({ minTotalSpend: num(e.target.value) })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="relay-aud-since">Ordered since</Label>
            <Input
              id="relay-aud-since"
              type="date"
              disabled={readOnly}
              value={since}
              onChange={(e) => {
                setSince(e.target.value);
                edit({ lastOrderAfter: e.target.value ? new Date(e.target.value).getTime() : undefined });
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** TiffinGrab's audiences as Relay's audience slot: the picked audience is the string the audience hook reads. */
export const audienceSlot: AudienceProp = { render: (slot) => <AudienceFields {...slot} /> };

"use client";

import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Skeleton } from "@foundry/ui/skeleton";
import type { AudienceProp, AudienceSlot } from "@relay/ui";
import { useEffect, useState, type ReactNode } from "react";
import type { AudienceOptions } from "@/lib/relay/audience-options";
import { audienceValue, parseAudienceValue, type Segment, type Selection } from "@/lib/relay/audience-value";
import Link from "@/lib/web/link";

export type CountAudience = (value: string) => Promise<number>;

const num = (raw: string): number | undefined => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n) ? n : undefined;
};

const day = (at: number) => new Date(at).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

function Row({ id, label, meta, checked, disabled, onToggle }: { id: string; label: string; meta?: ReactNode; checked: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={onToggle} />
      <label htmlFor={id} className="min-w-0 flex-1 truncate">
        {label}
      </label>
      {meta}
    </div>
  );
}

/** How many people the choice reaches, asked again a moment after it stops changing. */
function Reach({ value, count }: { value: string | null; count: CountAudience }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ for: string; n: number | null } | null>(null);
  const key = value === null ? null : `${attempt}|${value}`;

  useEffect(() => {
    if (value === null || key === null) return;
    let live = true;
    const timer = setTimeout(() => {
      count(value).then(
        (n) => live && setResult({ for: key, n }),
        () => live && setResult({ for: key, n: null }),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, value, count]);

  if (key === null) return <p className="text-sm text-muted-foreground">Nobody chosen yet</p>;
  if (result?.for !== key) {
    return (
      <div role="status" aria-label="Counting people">
        <Skeleton className="h-5 w-32" />
      </div>
    );
  }
  if (result.n === null) {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
        Could not count the people.
        <Button type="button" variant="ghost" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </Button>
      </p>
    );
  }
  return (
    <p role="status" className="text-sm font-medium">
      About {result.n.toLocaleString("en-CA")} people
    </p>
  );
}

export function AudienceFields({ value, onChange, readOnly, options, count }: AudienceSlot & { options: AudienceOptions; count: CountAudience }) {
  const [selection, setSelection] = useState<Selection>(() => parseAudienceValue(value));
  const [segmentOn, setSegmentOn] = useState(() => Object.keys(selection.segment).length > 0);
  const [since, setSince] = useState(() => (selection.segment.lastOrderAfter ? new Date(selection.segment.lastOrderAfter).toISOString().slice(0, 10) : ""));
  const [search, setSearch] = useState("");

  const change = (patch: Partial<Selection>) => {
    const next = { ...selection, ...patch };
    setSelection(next);
    onChange(audienceValue(next));
  };
  const edit = (patch: Segment) => change({ segment: { ...selection.segment, ...patch } });

  const needle = search.trim().toLowerCase();
  const matches = <T extends { name: string }>(rows: T[]) => rows.filter((r) => r.name.toLowerCase().includes(needle));
  const lists = matches(options.lists);
  const groups = matches(options.groups);
  const shownIds = lists.map((l) => l.id);

  return (
    <div className="grid gap-6">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <Reach value={audienceValue(selection)} count={count} />
        <p className="text-xs text-muted-foreground">Each person is mailed once. Unsubscribed people are skipped.</p>
      </div>

      <div className="grid gap-3">
        <Row id="aud-active" label="Active customers" checked={selection.active} disabled={readOnly} onToggle={() => change({ active: !selection.active })} />
        <Row
          id="aud-segment"
          label="A segment of customers"
          checked={segmentOn}
          disabled={readOnly}
          onToggle={() => {
            setSegmentOn(!segmentOn);
            if (segmentOn) {
              setSince("");
              change({ segment: {} });
            }
          }}
        />
        {segmentOn ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="aud-min-orders">Minimum orders</Label>
              <Input id="aud-min-orders" inputMode="numeric" placeholder="any" disabled={readOnly} defaultValue={selection.segment.minOrderCount ?? ""} onChange={(e) => edit({ minOrderCount: num(e.target.value) })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="aud-min-spend">Minimum total spend</Label>
              <Input id="aud-min-spend" inputMode="decimal" placeholder="any" disabled={readOnly} defaultValue={selection.segment.minTotalSpend ?? ""} onChange={(e) => edit({ minTotalSpend: num(e.target.value) })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="aud-since">Ordered since</Label>
              <Input
                id="aud-since"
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

      <Input type="search" aria-label="Search lists and groups" placeholder="Search lists and groups" value={search} onChange={(e) => setSearch(e.target.value)} />

      <section className="grid gap-3" aria-label="Saved lists">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium">Saved lists</h3>
          {readOnly || lists.length === 0 ? null : (
            <div className="flex gap-1">
              <Button type="button" variant="ghost" onClick={() => change({ lists: [...new Set([...selection.lists, ...shownIds])] })}>
                Select all lists
              </Button>
              <Button type="button" variant="ghost" onClick={() => change({ lists: selection.lists.filter((id) => !shownIds.includes(id)) })}>
                Clear lists
              </Button>
            </div>
          )}
        </div>
        {options.lists.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No saved lists yet.{" "}
            <Link href="/dashboard/notifications/contact-lists/import" className="underline underline-offset-4">
              Import a list
            </Link>
          </p>
        ) : lists.length === 0 ? (
          <p className="text-sm text-muted-foreground">No list matches the search.</p>
        ) : (
          <div className="grid max-h-72 gap-3 overflow-y-auto pr-2">
            {lists.map((l) => (
              <Row
                key={l.id}
                id={`aud-list-${l.id}`}
                label={l.name}
                checked={selection.lists.includes(l.id)}
                disabled={readOnly}
                onToggle={() => change({ lists: toggle(selection.lists, l.id) })}
                meta={
                  <span className="flex gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>{l.size.toLocaleString("en-CA")}</span>
                    <span className="w-14 text-right">{day(l.createdAt)}</span>
                  </span>
                }
              />
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-3" aria-label="Customer groups">
        <h3 className="text-sm font-medium">Customer groups</h3>
        {options.groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No customer groups yet.{" "}
            <Link href="/dashboard/customer-groups" className="underline underline-offset-4">
              Create a group
            </Link>
          </p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No group matches the search.</p>
        ) : (
          groups.map((g) => (
            <Row
              key={g.id}
              id={`aud-group-${g.id}`}
              label={g.name}
              checked={selection.groups.includes(g.id)}
              disabled={readOnly}
              onToggle={() => change({ groups: toggle(selection.groups, g.id) })}
              meta={<span className="text-xs text-muted-foreground tabular-nums">{g.size.toLocaleString("en-CA")}</span>}
            />
          ))
        )}
      </section>
    </div>
  );
}

/** TiffinGrab's audiences as Relay's audience slot: the picked audience is the string the audience hook reads. */
export const audienceSlot = (options: AudienceOptions, count: CountAudience): AudienceProp => ({
  render: (slot) => <AudienceFields {...slot} options={options} count={count} />,
});

"use client";

import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { SearchInput } from "@foundry/ui/admin/search-input";
import { ShowMore } from "@foundry/ui/admin/show-more";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/admin/table";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Skeleton } from "@foundry/ui/skeleton";
import type { AudienceProp, AudienceSlot } from "@relay/ui";
import { useEffect, useState, type ReactNode } from "react";
import type { AudienceOptions } from "@/lib/relay/audience-options.d1";
import { audienceValue, parseAudienceValue, type Segment, type Selection } from "@/lib/relay/audience-value";
import Link from "@/lib/web/link";

export type CountAudience = (value: string) => Promise<number>;

const num = (raw: string): number | undefined => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n) ? n : undefined;
};

const day = (at: number) => new Date(at).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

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
    <p role="status" className="text-2xl font-semibold tracking-tight tabular-nums">
      About {result.n.toLocaleString("en-CA")} people
    </p>
  );
}

/** How many lists show before "Show all": the newest ones are the ones picked most. */
const FIRST_LISTS = 8;

/** A framed table of things to tick, one per row. */
function Picks({ label, head, children }: { label: string; head: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40">{head}</TableRow>
        </TableHeader>
        <TableBody interactive>{children}</TableBody>
      </Table>
    </section>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <TableRow>
    <TableCell colSpan={3} className="text-muted-foreground">
      {children}
    </TableCell>
  </TableRow>
);

function Pick({ id, label, meta, checked, disabled, onToggle }: { id: string; label: string; meta: ReactNode[]; checked: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <TableRow>
      <TableCell className="w-full max-w-0">
        <div className="flex items-center gap-3">
          <Checkbox id={id} checked={checked} disabled={disabled} onChange={onToggle} />
          <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer truncate">
            {label}
          </label>
        </div>
      </TableCell>
      {meta.map((m, i) => (
        <TableCell key={i} className="text-right whitespace-nowrap text-muted-foreground tabular-nums">
          {m}
        </TableCell>
      ))}
    </TableRow>
  );
}

export function AudienceFields({ value, onChange, readOnly, options, count }: AudienceSlot & { options: AudienceOptions; count: CountAudience }) {
  const [selection, setSelection] = useState<Selection>(() => parseAudienceValue(value));
  const [segmentOn, setSegmentOn] = useState(() => Object.keys(selection.segment).length > 0);
  const [since, setSince] = useState(() => (selection.segment.lastOrderAfter ? new Date(selection.segment.lastOrderAfter).toISOString().slice(0, 10) : ""));
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);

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
  // A search shows everything it finds; otherwise a ticked list is never hidden.
  const shown = all || needle ? lists : lists.filter((l, i) => i < FIRST_LISTS || selection.lists.includes(l.id));
  const found = lists.map((l) => l.id);
  const ticked = found.filter((id) => selection.lists.includes(id)).length;

  return (
    <div className="grid w-full max-w-3xl gap-4">
      <div className="grid gap-1">
        <div className="flex min-h-8 items-center">
          <Reach value={audienceValue(selection)} count={count} />
        </div>
        <p className="text-xs text-muted-foreground">Each person is mailed once. Unsubscribed people are skipped.</p>
      </div>

      <SearchInput aria-label="Search lists and groups" placeholder="Search lists and groups" value={search} onValueChange={setSearch} />

      <Picks label="Customers" head={<TableHead colSpan={3}>Customers</TableHead>}>
        <Pick id="aud-active" label="Active customers" meta={[]} checked={selection.active} disabled={readOnly} onToggle={() => change({ active: !selection.active })} />
        <Pick
          id="aud-segment"
          label="A segment of customers"
          meta={[]}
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
          <TableRow>
            <TableCell colSpan={3}>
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
            </TableCell>
          </TableRow>
        ) : null}
      </Picks>

      <Picks
        label="Saved lists"
        head={
          <>
            <TableHead className="w-full">
              <div className="flex items-center gap-3">
                <Checkbox
                  aria-label="Select all lists"
                  checked={found.length > 0 && ticked === found.length}
                  indeterminate={ticked > 0 && ticked < found.length}
                  disabled={readOnly || found.length === 0}
                  onChange={() => change({ lists: ticked === found.length ? selection.lists.filter((id) => !found.includes(id)) : [...new Set([...selection.lists, ...found])] })}
                />
                Saved lists
              </div>
            </TableHead>
            <TableHead className="text-right">People</TableHead>
            <TableHead className="text-right">Saved</TableHead>
          </>
        }
      >
        {options.lists.length === 0 ? (
          <Note>
            No saved lists yet.{" "}
            <Link href="/dashboard/notifications/contact-lists/import" className="underline underline-offset-4">
              Import a list
            </Link>
          </Note>
        ) : lists.length === 0 ? (
          <Note>No list matches the search.</Note>
        ) : (
          shown.map((l) => (
            <Pick
              key={l.id}
              id={`aud-list-${l.id}`}
              label={l.name}
              meta={[l.size.toLocaleString("en-CA"), day(l.createdAt)]}
              checked={selection.lists.includes(l.id)}
              disabled={readOnly}
              onToggle={() => change({ lists: toggle(selection.lists, l.id) })}
            />
          ))
        )}
      </Picks>
      {!needle && lists.length > FIRST_LISTS ? (
        <ShowMore type="button" expanded={all} showMoreLabel={`Show all ${lists.length} lists`} showLessLabel="Show fewer" onClick={() => setAll(!all)} />
      ) : null}

      <Picks
        label="Customer groups"
        head={
          <>
            <TableHead className="w-full">Customer groups</TableHead>
            <TableHead className="text-right">People</TableHead>
          </>
        }
      >
        {options.groups.length === 0 ? (
          <Note>
            No customer groups yet.{" "}
            <Link href="/dashboard/customer-groups" className="underline underline-offset-4">
              Create a group
            </Link>
          </Note>
        ) : groups.length === 0 ? (
          <Note>No group matches the search.</Note>
        ) : (
          groups.map((g) => (
            <Pick
              key={g.id}
              id={`aud-group-${g.id}`}
              label={g.name}
              meta={[g.size.toLocaleString("en-CA")]}
              checked={selection.groups.includes(g.id)}
              disabled={readOnly}
              onToggle={() => change({ groups: toggle(selection.groups, g.id) })}
            />
          ))
        )}
      </Picks>
    </div>
  );
}

/** TiffinGrab's audiences as Relay's audience slot: the picked audience is the string the audience hook reads. */
export const audienceSlot = (options: AudienceOptions, count: CountAudience): AudienceProp => ({
  render: (slot) => <AudienceFields {...slot} options={options} count={count} />,
});

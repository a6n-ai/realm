"use client";

import Link from "@/lib/web/link";
import { HoverHint } from "@/components/ds/hover-hint";
import { useMemo } from "react";
import { useSearchParams } from "@/lib/web/navigation";
import { CalendarOffIcon, CalendarPlusIcon, UsersIcon } from "lucide-react";
import { TableCell } from "@foundry/ui/table";
import { DataTable, RowActions, TonePill, type Column, type FacetDef, type Tone } from "@/components/ds";
import { ReuiFacetFilters } from "@/components/filters/reui-facet-filters";
import { humanDate } from "@/lib/deliveries/view";
import { parseSort, sortRows } from "@foundry/design-system/list-sort";
import type { HolidayClosedRow, HolidayOutcome, HolidayRow, NeedsPlacingRow } from "@/lib/deliveries/holidays.service.d1";
import { HolidayRowActions } from "./holiday-row-actions";
import { PlacingActions } from "./placing-actions";
import { PlacingWhy } from "./placing-why";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

export type HolidayListRow = HolidayRow & { needsPlacing: number };

type Key = "date" | "name" | "organization" | "closed" | "needsPlacing" | "declaredBy" | "status";

const COLUMNS: readonly Column<Key | "actions">[] = [
  { key: "date", label: "Date", sortable: true, width: "w-28" },
  { key: "name", label: "Name", sortable: true, width: "w-72" },
  { key: "organization", label: "Organization", sortable: true, width: "w-32" },
  { key: "status", label: "Status", sortable: true, width: "w-24" },
  { key: "closed", label: "Closed", sortable: true, align: "right", width: "w-20" },
  { key: "needsPlacing", label: "To place", sortable: true, align: "right", width: "w-24" },
  { key: "declaredBy", label: "Declared by", sortable: true, width: "w-28" },
  { key: "actions", label: "", align: "right", width: "w-36" },
];
const SORT_KEYS = COLUMNS.filter((c) => c.sortable).map((c) => c.key) as Key[];

type When = "upcoming" | "today" | "past";
const WHEN: Record<When, string> = { upcoming: "Upcoming", today: "Today", past: "Past" };
const whenOf = (date: string, today: string): When => (date > today ? "upcoming" : date === today ? "today" : "past");

const VALUE: Record<Key, (r: HolidayListRow) => string | number | null> = {
  date: (r) => r.date,
  name: (r) => r.name,
  organization: (r) => r.organizationName,
  status: (r) => r.date,
  closed: (r) => r.closed,
  needsPlacing: (r) => r.needsPlacing,
  declaredBy: (r) => r.declaredBy,
};

const picked = (v: string | null) => (v ?? "").split(",").filter(Boolean);

export function HolidaysTable({ rows, today }: { rows: HolidayListRow[]; today: string }) {
  const sp = useSearchParams();
  const sortParam = sp.get("sort") ?? undefined;
  const dirParam = sp.get("dir") ?? undefined;
  const whenParam = sp.get("when");
  const orgParam = sp.get("organization");

  const spec = useMemo<FacetDef[]>(() => {
    const orgs = [...new Map(rows.map((r) => [r.organizationId, r.organizationName])).entries()];
    return [
      { kind: "multi", field: "when", label: "When", options: (Object.keys(WHEN) as When[]).map((value) => ({ value, label: WHEN[value] })) },
      ...(orgs.length > 1 ? [{ kind: "multi" as const, field: "organization", label: "Organization", options: orgs.map(([value, label]) => ({ value, label })) }] : []),
    ];
  }, [rows]);

  const shown = useMemo(() => {
    const whens = picked(whenParam);
    const orgs = picked(orgParam);
    const filtered = rows.filter((r) => (!whens.length || whens.includes(whenOf(r.date, today))) && (!orgs.length || orgs.includes(r.organizationId)));
    const sort = parseSort({ sort: sortParam, dir: dirParam }, SORT_KEYS, { column: "date", dir: "desc" });
    return { sort, rows: sortRows(filtered, sort, (r, column) => VALUE[column](r)) };
  }, [rows, today, whenParam, orgParam, sortParam, dirParam]);

  return (
    <DataTable
      columns={COLUMNS}
      rows={shown.rows}
      rowKey={(r) => r.publicId}
      sort={shown.sort}
      rowClassName={() => "group/row"}
      search={{ keys: ["name", "organizationName", "declaredBy", "date"], placeholder: "Search holiday, organization, staff…", shortPlaceholder: "Search…" }}
      filters={<ReuiFacetFilters spec={spec} />}
      pagination="client"
      emptyIcon={CalendarOffIcon}
      emptyMessage="No holidays yet. Declare one and every delivery on that day is paused and added back at the end of its plan."
      emptySearchMessage="No holidays match your search."
      renderRow={(r) => {
        const when = whenOf(r.date, today);
        return (
          <>
            <TableCell numeric className="whitespace-nowrap tabular-nums">{humanDate(r.date)}</TableCell>
            <TableCell className="font-medium"><HoverHint text={r.name}><Link className="hover:underline" href={`/dashboard/settings/holidays/${r.publicId}`}>{r.name}</Link></HoverHint></TableCell>
            <TableCell className="text-muted-foreground">{r.organizationName}</TableCell>
            <TableCell><TonePill tone={when === "past" ? "neutral" : when === "today" ? "warn" : "brand"}>{WHEN[when]}</TonePill></TableCell>
            <TableCell numeric className="text-right tabular-nums">{r.closed}</TableCell>
            <TableCell numeric className="text-right tabular-nums">{r.needsPlacing}</TableCell>
            <TableCell className="text-muted-foreground">{r.declaredBy ?? "-"}</TableCell>
            <TableCell className="text-right">
              <RowActions>
                <HolidayRowActions publicId={r.publicId} name={r.name} canReapply={r.date >= today} canRemove={r.date > today} />
              </RowActions>
            </TableCell>
          </>
        );
      }}
    />
  );
}

export function HolidaysTableSkeleton() {
  return <TableRowsSkeleton columns={COLUMNS} search="Search holiday, organization, staff…" filters={[]} />;
}

const PLACING_COLUMNS: readonly Column<"closedDay" | "order" | "customer" | "tiffins" | "email" | "canGo" | "why" | "actions">[] = [
  { key: "closedDay", label: "Closed day" },
  { key: "order", label: "Order" },
  { key: "customer", label: "Customer" },
  { key: "tiffins", label: "Tiffins", align: "right" },
  { key: "email", label: "Email" },
  { key: "canGo", label: "Can go on" },
  { key: "why", label: "Why it was not placed" },
  { key: "actions", label: "", align: "right", width: "w-32" },
];

const MAIL_TONE: Record<string, Tone> = { sent: "ok", delivered: "ok", opened: "ok", pending: "warn", failed: "bad", bounced: "bad", complained: "bad", rejected: "bad" };

function MailPill({ mail }: { mail: NeedsPlacingRow["mail"] }) {
  if (!mail) return <TonePill tone="faint">Not sent</TonePill>;
  const pill = <TonePill tone={MAIL_TONE[mail.status] ?? "neutral"}>{mail.status[0]!.toUpperCase() + mail.status.slice(1)}</TonePill>;
  return <HoverHint text={mail.error}><span>{pill}</span></HoverHint>;
}

function CanGo({ row }: { row: NeedsPlacingRow }) {
  if (!row.canGo) return <span className="text-muted-foreground text-sm">No free weekday found</span>;
  const days = row.canGo.map(humanDate).join(", ");
  return (
    <div className="flex flex-col gap-1 whitespace-normal">
      <span className="text-sm">{days}</span>
      {row.clash.length > 0 && <TonePill tone="warn">Another plan runs on {row.clash.length > 1 ? "these days" : "that day"}</TonePill>}
    </div>
  );
}

export function NeedsPlacingTable({ rows, today }: { rows: NeedsPlacingRow[]; today: string }) {
  return (
    <DataTable
      columns={PLACING_COLUMNS}
      rows={rows}
      rowKey={(w) => w.deliveryPublicId}
      pagination="client"
      emptyIcon={CalendarPlusIcon}
      emptyMessage="Nothing waiting to be placed."
      renderRow={(w) => (
        <>
          <TableCell className="whitespace-nowrap">{humanDate(w.date)} · {w.holidayName}</TableCell>
          <TableCell mono className="font-mono text-xs">
            <Link className="hover:underline" href={`/dashboard/orders/${w.orderPublicId}`}>{w.orderCode}</Link>
          </TableCell>
          <TableCell><Link className="hover:underline" href={`/dashboard/orders/${w.orderPublicId}`}>{w.customerName}</Link></TableCell>
          <TableCell numeric className="text-right tabular-nums">{w.tiffins}</TableCell>
          <TableCell><MailPill mail={w.mail} /></TableCell>
          <TableCell><CanGo row={w} /></TableCell>
          <TableCell><PlacingWhy row={w} /></TableCell>
          <TableCell><PlacingActions deliveryPublicId={w.deliveryPublicId} orderPublicId={w.orderPublicId} label={`${w.customerName} · ${w.orderCode}`} date={w.date} canGo={w.canGo} options={w.options} /></TableCell>
        </>
      )}
    />
  );
}

const CLOSED_COLUMNS: readonly Column<"customer" | "order" | "tiffins" | "outcome">[] = [
  { key: "customer", label: "Customer" },
  { key: "order", label: "Order" },
  { key: "tiffins", label: "Tiffins", align: "right" },
  { key: "outcome", label: "Where it went" },
];

export function outcomeLabel(o: HolidayOutcome): { text: string; tone: Tone } {
  switch (o.kind) {
    case "placed": return { text: `Placed on ${o.dates.map(humanDate).join(", ")}`, tone: "ok" };
    case "moved": return { text: `Moved to ${humanDate(o.date)}${o.merged ? " (with that day's delivery)" : ""}`, tone: "ok" };
    case "needs_placing": return { text: o.trial ? "Trial: needs placing or dismiss" : "Needs placing", tone: "warn" };
    case "dismissed": return { text: "Dismissed", tone: "neutral" };
    case "back_on": return { text: "Back on schedule", tone: "brand" };
    case "cancelled": return { text: "Plan cancelled or over", tone: "faint" };
  }
}

/** Every delivery the holiday closed, and where its tiffin went. */
export function ClosedDaysTable({ rows }: { rows: HolidayClosedRow[] }) {
  return (
    <DataTable
      columns={CLOSED_COLUMNS}
      rows={rows}
      rowKey={(r) => r.deliveryPublicId}
      pagination="client"
      search={{ keys: ["customerName", "orderCode"], placeholder: "Search customer or order…", shortPlaceholder: "Search…" }}
      emptyIcon={UsersIcon}
      emptyMessage="No deliveries were on this day."
      emptySearchMessage="No deliveries match your search."
      renderRow={(r) => {
        const { text, tone } = outcomeLabel(r.outcome);
        return (
          <>
            <TableCell className="font-medium"><Link className="hover:underline" href={`/dashboard/orders/${r.orderPublicId}`}>{r.customerName}</Link></TableCell>
            <TableCell mono className="font-mono text-xs"><Link className="underline-offset-2 hover:underline" href={`/dashboard/orders/${r.orderPublicId}`}>{r.orderCode}</Link></TableCell>
            <TableCell numeric className="text-right tabular-nums">{r.tiffins}</TableCell>
            <TableCell><TonePill tone={tone}>{text}</TonePill></TableCell>
          </>
        );
      }}
    />
  );
}

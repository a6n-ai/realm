"use client";

import { useEffect, useState, type ReactNode } from "react";
import { daysBetween } from "@foundry/commons/util/dates";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { zonedDateIso } from "@foundry/commons";
import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { RefreshCwIcon, UsersIcon } from "lucide-react";
import { FactTag } from "./fact-tags";
import { formatMoney as fmt } from "@foundry/commons";
import { TableCell } from "@foundry/ui/table";
import { Badge } from "@/components/reui/badge";
import { DataTable, ListPagination, type Column, type FacetDef } from "@/components/ds";
import { ListSearchFilters } from "@/components/filters/reui-facet-filters";
import { humanDate } from "@/lib/deliveries/view";
import { rowStatus, statusLabel, type RenewalRowStatus } from "@/lib/renewals/filters";
import { LOST_REASON_LABELS } from "@/lib/inquiries/lost-reason.d1";
import type { RenewalListRow as RenewalRow, RenewedListRow as RenewedCustomerRow } from "@/lib/renewals/renewals.page-data.d1";
import { formatEpoch } from "@/lib/format/datetime";
import { useTimezone } from "@foundry/design-system/timezone-provider";
import { EstimateButton } from "./estimate-button";
import { TrackStatusPill } from "./_track/track-status";
import { RenewalsColumnsPicker } from "./renewals-columns-picker";
import {
  DEFAULT_PLAN_TABLE_COLUMNS,
  FACT_COLUMN,
  PLAN_TABLE_COLUMNS,
  allowedPlanColumns,
  loadPlanTableColumns,
  planTableColumnDefs,
  savePlanTableColumns,
  type PlanTableColumnKey,
} from "./renewal-table-columns";
import { HoverHint } from "@/components/ds/hover-hint";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

const STATUS_VARIANT: Record<RenewalRowStatus, "success-light" | "warning-light" | "info-light" | "secondary" | "destructive-light"> = {
  renewed: "success-light",
  unpaid: "warning-light",
  waitlisted: "info-light",
  not_renewed: "secondary",
  lapsed: "destructive-light",
};

const ACTIVITY_LABEL: Record<string, string> = {
  note: "Note",
  call: "Call",
  whatsapp: "WhatsApp",
  email: "Email",
  callback: "Callback",
  reminder_sent: "Reminder sent",
  status_change: "Status changed",
};

function whenLabel(lastTiffin: string, today: string) {
  const d = daysBetween(today, lastTiffin);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/** Rows open the customer's renewal page; an order with no account falls back to the order. */
const renewalHref = (r: { customerPublicId: string | null; orderPublicId: string }) =>
  r.customerPublicId ? `/dashboard/renewals/customers/${r.customerPublicId}` : `/dashboard/orders/${r.orderPublicId}`;

function planCell(key: PlanTableColumnKey, r: RenewalRow, today: string, trial: boolean, tz: string, visible: ReadonlySet<PlanTableColumnKey>): ReactNode {
  switch (key) {
    case "customer":
      return (
        <TableCell key={key} className="font-medium">
          <Link href={renewalHref(r)} className="group-hover:underline">{r.customerName}</Link>
          {!visible.has(FACT_COLUMN.priorPlans) && (
            <FactTag fact="priorPlans" n={r.priorPlans} title={`Renewed ${r.priorPlans}× before`} />
          )}
          {!visible.has(FACT_COLUMN.holds) && (
            <FactTag fact="holds" n={r.holds} title={`${r.holds} ${r.holds === 1 ? "day" : "days"} held or paused on this plan`} />
          )}
          {!visible.has(FACT_COLUMN.openTickets) && (
            <FactTag fact="openTickets" n={r.openTickets} title={`${r.openTickets} open ${r.openTickets === 1 ? "ticket" : "tickets"}`} />
          )}
        </TableCell>
      );
    case "phone":
      return (
        <TableCell numeric key={key} className="tabular-nums">
          {r.phone ?? <span className="text-muted-foreground">—</span>}
        </TableCell>
      );
    case "mealSize":
      return <TableCell key={key}>{r.mealSize}</TableCell>;
    case "planName":
      return <TableCell key={key}>{r.planName}</TableCell>;
    case "type":
      return (
        <TableCell key={key}>
          <Badge variant="secondary">{r.trial ? "Trial" : "Regular"}</Badge>
        </TableCell>
      );
    case "last":
      return (
        <TableCell numeric key={key} className="tabular-nums">
          {r.lastTiffin ? (
            <HoverHint text={humanDate(r.lastTiffin)}>
              <span>
                {humanDate(r.lastTiffin)} <span className="text-muted-foreground">· {whenLabel(r.lastTiffin, today)}</span>
              </span>
            </HoverHint>
          ) : (
            <span className="text-muted-foreground">No tiffins</span>
          )}
        </TableCell>
      );
    case "outcome":
      return (
        <TableCell key={key}>
          <Badge variant={STATUS_VARIANT[rowStatus(r.status, r.lastTiffin, today)]}>{statusLabel(rowStatus(r.status, r.lastTiffin, today), trial)}</Badge>
        </TableCell>
      );
    case "track":
      return (
        <TableCell key={key} className="whitespace-nowrap">
          <TrackStatusPill status={r.track} source={r.trackSource} />
        </TableCell>
      );
    case "lostReason":
      return (
        <TableCell key={key}>
          {r.lostReason ? LOST_REASON_LABELS[r.lostReason] : <span className="text-muted-foreground">—</span>}
        </TableCell>
      );
    case "laterBookedAt": {
      if (r.laterBookedAt == null) {
        return (
          <TableCell key={key}>
            <span className="text-muted-foreground">—</span>
          </TableCell>
        );
      }
      return (
        <TableCell numeric key={key} className="tabular-nums">
          {formatEpoch(r.laterBookedAt, { mode: "date", timeZone: tz })}
        </TableCell>
      );
    }
    case "nextFollowUp": {
      const followIso = r.nextFollowUpAt != null ? zonedDateIso(r.nextFollowUpAt, tz) : null;
      const overdue = followIso != null && followIso < today;
      return (
        <TableCell numeric key={key} className="whitespace-nowrap tabular-nums">
          {followIso ? (
            <span className={overdue ? "text-destructive" : undefined}>
              {humanDate(followIso)}
              {overdue && <span className="text-xs"> · overdue</span>}
            </span>
          ) : (
            <span className="text-muted-foreground">None</span>
          )}
        </TableCell>
      );
    }
    case "lastActivity":
      return (
        <TableCell key={key}>
          {r.lastActivity ? (
            <HoverHint text={r.lastActivity.note ?? ACTIVITY_LABEL[r.lastActivity.type] ?? r.lastActivity.type}>
              <span className="text-muted-foreground block truncate text-xs">
                {r.lastActivity.note ?? ACTIVITY_LABEL[r.lastActivity.type] ?? r.lastActivity.type}
              </span>
            </HoverHint>
          ) : (
            <span className="text-muted-foreground text-xs">—</span>
          )}
        </TableCell>
      );
    case "priorPlans":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {r.priorPlans}
        </TableCell>
      );
    case "holds":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {r.holds}
        </TableCell>
      );
    case "openTickets":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {r.openTickets}
        </TableCell>
      );
    case "coins":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {r.walletCoins} <span className="text-muted-foreground">coins</span>
        </TableCell>
      );
    case "spent":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {fmt(Number(r.totalSpent))}
        </TableCell>
      );
    case "total":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          <HoverHint text={r.prevOrderTotal != null ? `Plan before this one: ${fmt(Number(r.prevOrderTotal))}` : "No plan before this one"}>
            <span>{fmt(Number(r.planTotal))}</span>
          </HoverHint>
        </TableCell>
      );
    case "prevPlanTotal":
      return (
        <TableCell numeric key={key} className="text-right tabular-nums">
          {r.prevOrderTotal != null ? fmt(Number(r.prevOrderTotal)) : <span className="text-muted-foreground">—</span>}
        </TableCell>
      );
    case "actions":
      return (
        <TableCell key={key} className="text-right">
          <EstimateButton orderPublicId={r.orderPublicId} />
        </TableCell>
      );
    default: {
      const _exhaustive: never = key;
      return _exhaustive;
    }
  }
}

export function RenewalsList({ rows, total, page, size, trial, today, spec, canWallet, canFinance }: { rows: RenewalRow[]; total: number; page: number; size: number; trial: boolean; today: string; spec: FacetDef[]; canWallet: boolean; canFinance: boolean }) {
  const tz = useTimezone();
  // SSR + skeleton use defaults; prefs hydrate after mount (one client reflow).
  const [visible, setVisible] = useState<PlanTableColumnKey[]>(() => [...DEFAULT_PLAN_TABLE_COLUMNS]);
  useEffect(() => {
    setVisible(loadPlanTableColumns());
  }, []);

  const may = { wallet: canWallet, finance: canFinance };
  const shown = allowedPlanColumns(visible, may);
  const columns = planTableColumnDefs(shown);
  const visibleSet = new Set(shown);

  function onColumnsChange(next: PlanTableColumnKey[]) {
    setVisible(savePlanTableColumns(next));
  }

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        serialOffset={pageOffset(page, size)}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.orderPublicId}
        idAccessor={(r) => r.code}
        // Row click opens the customer's renewal page; each plan there links to its order.
        idHref={renewalHref}
        idLabel="Order"
        rowClassName={() => "group"}
        filters={
          <ListSearchFilters
            spec={spec}
            placeholder="Search name, order or phone…"
            shortPlaceholder="Search…"
          />
        }
        actions={<RenewalsColumnsPicker visible={visible} offered={allowedPlanColumns(PLAN_TABLE_COLUMNS.map((c) => c.key), may)} onChange={onColumnsChange} />}
        emptyIcon={RefreshCwIcon}
        emptyMessage={trial ? "No trials in this date range. Pick a wider range or another date type." : "No plans in this date range. Pick a wider range or another date type."}
        emptySearchMessage="No plans match your search."
        renderRow={(r) => <>{shown.map((key) => planCell(key, r, today, trial, tz, visibleSet))}</>}
      />
      <ListPagination page={page} size={size} total={total} />
    </div>
  );
}

export function RenewalsListSkeleton() {
  return <TableRowsSkeleton columns={planTableColumnDefs(DEFAULT_PLAN_TABLE_COLUMNS)} hasId search="Search name, order or phone…" filters={["Ending within", "Ended in last", "Status"]} firstColumnLines={2} />;
}

const CUSTOMER_COLUMNS: readonly Column<"customer" | "renewals" | "lastRenewed" | "current" | "spent">[] = [
  { key: "customer", label: "Customer" },
  { key: "renewals", label: "Renewals", align: "right" },
  { key: "lastRenewed", label: "Last renewed" },
  { key: "current", label: "Current plan" },
  { key: "spent", label: "Spent", align: "right" },
];

export function RenewedCustomersList({ rows, total, page, size, today, spec, canFinance }: { rows: RenewedCustomerRow[]; total: number; page: number; size: number; today: string; spec: FacetDef[]; canFinance: boolean }) {
  const tz = useTimezone();
  const router = useRouter();
  return (
    <div className="flex flex-col gap-4">
      <DataTable
        serialOffset={pageOffset(page, size)}
        columns={canFinance ? CUSTOMER_COLUMNS : CUSTOMER_COLUMNS.filter((c) => c.key !== "spent")}
        rows={rows}
        rowKey={(r) => r.customerPublicId}
        onRowClick={(r) => router.push(`/dashboard/renewals/customers/${r.customerPublicId}`)}
        rowClassName={() => "group"}
        filters={<ListSearchFilters spec={spec} placeholder="Search name, phone or email…" shortPlaceholder="Search…" />}
        emptyIcon={UsersIcon}
        emptyMessage="No customer has renewed in this range. Pick a longer Renewed in last range."
        emptySearchMessage="No customers match your search."
        renderRow={(r) => (
          <>
            <TableCell className="font-medium">
              <Link href={`/dashboard/renewals/customers/${r.customerPublicId}`} className="group-hover:underline">{r.customerName || "Unnamed customer"}</Link>
              {r.phone && <span className="text-muted-foreground ml-2 text-xs font-normal tabular-nums">{r.phone}</span>}
            </TableCell>
            <TableCell numeric className="text-right tabular-nums">{r.renewals} <span className="text-muted-foreground">of {r.plans} plans</span></TableCell>
            <TableCell numeric className="tabular-nums">{formatEpoch(r.lastRenewedAt, { mode: "date", timeZone: tz })}</TableCell>
            <TableCell>
              {r.currentMealSize ? (
                <>
                  {r.currentMealSize}
                  {r.currentLastTiffin && <span className="text-muted-foreground"> · ends {whenLabel(r.currentLastTiffin, today)}</span>}
                </>
              ) : (
                <span className="text-muted-foreground">None running</span>
              )}
            </TableCell>
            {canFinance && <TableCell numeric className="text-right tabular-nums">{fmt(Number(r.totalSpent))}</TableCell>}
          </>
        )}
      />
      <ListPagination page={page} size={size} total={total} />
    </div>
  );
}

export function RenewedCustomersListSkeleton() {
  return <TableRowsSkeleton columns={CUSTOMER_COLUMNS} search="Search name, phone or email…" filters={["Renewed in last"]} />;
}

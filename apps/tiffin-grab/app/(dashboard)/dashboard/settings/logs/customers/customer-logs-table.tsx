"use client";

import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import Link from "@/lib/web/link";
import { UserRoundSearchIcon } from "lucide-react";
import { Badge } from "@foundry/ui/badge";
import { TableCell } from "@foundry/ui/table";
import { DataTable, ListPagination, type Column } from "@/components/ds";
import { ReuiFacetFilters } from "@/components/filters/reui-facet-filters";
import { useTimezone } from "@foundry/design-system/timezone-provider";
import {
  CUSTOMER_ACTIVITY_CATEGORY_LABELS,
  CUSTOMER_ACTIVITY_FACETS,
} from "@/lib/customer-activity/log-facets";
import { formatEpoch } from "@/lib/format/datetime";
import { describeActivityVia } from "@/lib/order-activity/order-activity-describe";
import type { SortState } from "@foundry/design-system/list-sort";
import type {
  CustomerActivityActorKind,
  CustomerActivityListRow,
  CustomerActivitySortColumn,
} from "@/lib/customer-activity/customer-activities-list.shape";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

const COLUMNS: readonly Column<CustomerActivitySortColumn | "customer" | "activity" | "details" | "by">[] =
  [
    { key: "time", label: "When", sortable: true },
    { key: "customer", label: "Customer" },
    { key: "activity", label: "Activity" },
    { key: "details", label: "Details" },
    { key: "by", label: "By" },
  ];

function ActorBadge({ kind, label, source }: { kind: CustomerActivityActorKind; label: string; source: string | null }) {
  const via = describeActivityVia(source);
  if (kind === "system") {
    return <span className="text-muted-foreground">{via ? `${label} ${via}` : label}</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="text-foreground">{label}</span>
      <Badge variant={kind === "staff" ? "secondary" : "outline"} className="text-caption-2">
        {kind === "staff" ? "Admin" : "Customer"}
      </Badge>
      {via ? <span className="text-muted-foreground">{via}</span> : null}
    </span>
  );
}

export function CustomerLogsTable({
  rows,
  total,
  page,
  size,
  sort,
  hideDate = false,
}: {
  rows: CustomerActivityListRow[];
  total: number;
  page: number;
  size: number;
  sort: SortState<CustomerActivitySortColumn>;
  hideDate?: boolean;
}) {
  const timezone = useTimezone();
  const formatTime = (value: number) =>
    formatEpoch(value, { mode: "datetime", timeZone: timezone });

  return (
    <div className="space-y-4">
      <DataTable
        serialOffset={pageOffset(page, size)}
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.publicId}
        serial={false}
        sort={sort as SortState<(typeof COLUMNS)[number]["key"]>}
        search={{
          placeholder: "Search customer name or email…",
          shortPlaceholder: "Search customer…",
          debounceMs: 250,
        }}
        filters={<ReuiFacetFilters spec={CUSTOMER_ACTIVITY_FACETS} hideDate={hideDate} />}
        emptyIcon={UserRoundSearchIcon}
        emptyMessage="No customer activity yet."
        emptySearchMessage="No customer activity matches your filters."
        renderRow={(row) => (
          <>
            <TableCell numeric className="text-muted-foreground whitespace-nowrap text-xs tabular-nums">
              {formatTime(row.createdAt)}
            </TableCell>
            <TableCell>
              <Link
                href={`/dashboard/customers/${row.customerPublicId}`}
                className="font-medium hover:underline"
              >
                {row.customerName}
              </Link>
              <div className="text-muted-foreground text-xs">{row.customerEmail}</div>
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{row.action}</span>
                <Badge variant="outline" className="text-caption-2">
                  {CUSTOMER_ACTIVITY_CATEGORY_LABELS[row.category]}
                </Badge>
              </div>
              <Link
                href={row.href}
                className="text-muted-foreground text-xs hover:text-foreground hover:underline"
              >
                {row.contextLabel}
              </Link>
            </TableCell>
            <TableCell className="text-muted-foreground max-w-[300px] truncate text-xs">
              {row.details ?? "—"}
            </TableCell>
            <TableCell className="whitespace-nowrap text-xs">
              <ActorBadge kind={row.actorKind} label={row.by} source={row.source} />
            </TableCell>
          </>
        )}
        mobileCard={(row) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium">{row.action}</p>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {formatTime(row.createdAt)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href={`/dashboard/customers/${row.customerPublicId}`}
                className="text-sm hover:underline"
              >
                {row.customerName}
              </Link>
              <Badge variant="outline" className="text-caption-2">
                {CUSTOMER_ACTIVITY_CATEGORY_LABELS[row.category]}
              </Badge>
            </div>
            {row.details ? (
              <p className="text-muted-foreground text-xs">{row.details}</p>
            ) : null}
            <div className="text-xs">
              <ActorBadge kind={row.actorKind} label={row.by} source={row.source} />
            </div>
            <Link
              href={row.href}
              className="text-muted-foreground text-xs hover:text-foreground hover:underline"
            >
              {row.contextLabel}
            </Link>
          </div>
        )}
      />
      <ListPagination page={page} size={size} total={total} />
    </div>
  );
}

export function CustomerLogsTableSkeleton() {
  return <TableRowsSkeleton columns={COLUMNS} serial={false} search="Search customer name or email…" filters={[]} />;
}

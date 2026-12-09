"use client";

import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import Link from "@/lib/web/link";
import { CoinsIcon } from "lucide-react";
import { DataTable, ListPagination, type Column, type FacetDef, type SortState } from "@/components/ds";
import { ListSearchFilters } from "@/components/filters/reui-facet-filters";
import { MemoCell } from "@/components/dashboard/memo-cell";
import { TableCell } from "@foundry/ui/table";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

export type CustomerWalletColumn = "time" | "event" | "source" | "coins" | "order" | "memo";

export type CustomerWalletRow = {
  publicId: string;
  when: string;
  direction: "credit" | "debit";
  eventLabel: string | null;
  sourceLabel: string;
  coins: number;
  memo: string | null;
  orderLabel: string | null;
  orderHref: string | null;
  groupName: string | null;
  groupHref: string | null;
  givenBy: string | null;
};

// Event+Source and Order+Group share a column each so Memo fits on screen.
const COLUMNS: readonly Column<CustomerWalletColumn | "ref" | "givenBy">[] = [
  { key: "time", label: "When", sortable: true, width: "w-40" },
  { key: "source", label: "Type", sortable: true, width: "w-36" },
  { key: "coins", label: "Coins", sortable: true, align: "right", width: "w-20" },
  { key: "ref", label: "Reference", width: "w-40" },
  { key: "givenBy", label: "Given by", width: "w-28" },
  { key: "memo", label: "Memo", sortable: true },
];

export function CustomerWalletTable({ rows, spec, sort, total, page, size }: {
  rows: CustomerWalletRow[];
  spec: FacetDef[];
  sort: SortState<CustomerWalletColumn>;
  total: number;
  page: number;
  size: number;
}) {
  return (
    <>
      <DataTable
        serialOffset={pageOffset(page, size)}
        columns={COLUMNS}
        rows={rows}
        rowKey={(r) => r.publicId}
        sort={sort}
        filters={<ListSearchFilters spec={spec} dateControl="external" placeholder="Search memo or source…" shortPlaceholder="Search…" />}
        emptyIcon={CoinsIcon}
        emptyMessage="No wallet activity yet. Use Adjust coins above, or Wallet → Give coins, to add some."
        emptySearchMessage="No wallet entries match your search or filters."
        renderRow={(r) => {
          const credit = r.direction === "credit";
          return (
            <>
              <TableCell numeric className="whitespace-nowrap tabular-nums text-muted-foreground">{r.when}</TableCell>
              <TableCell className="truncate">{r.eventLabel ?? r.sourceLabel}</TableCell>
              <TableCell numeric className={`text-right tabular-nums ${credit ? "text-ok" : "text-bad"}`}>
                {credit ? "+" : "−"}
                {r.coins}
              </TableCell>
              <TableCell className="truncate">
                {r.orderHref && r.orderLabel ? (
                  <Link href={r.orderHref} className="text-muted-foreground hover:underline">{r.orderLabel}</Link>
                ) : r.groupHref && r.groupName ? (
                  <Link href={r.groupHref} className="hover:underline">{r.groupName}</Link>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground">{r.givenBy ?? "—"}</TableCell>
              <MemoCell memo={r.memo} />
            </>
          );
        }}
      />
      <ListPagination page={page} size={size} total={total} />
    </>
  );
}

export function CustomerWalletTableSkeleton() {
  return <TableRowsSkeleton columns={COLUMNS} search="Search memo or source…" filters={["Source", "Direction"]} />;
}

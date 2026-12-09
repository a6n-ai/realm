"use client";

import Link from "@/lib/web/link";
import { FileSearchIcon } from "lucide-react";
import { DataTable, OrderStatusBadge, type Column } from "@/components/ds";
import { TableCell } from "@foundry/ui/table";
import { useFormatMoney } from "@/components/app-currency";

export type NeedsReviewTableRow = {
  id: string;
  href: string;
  deploymentId: string;
  fullName: string;
  status: string;
  paid: number;
  total: number;
  diff: number;
  reason: string;
};

const COLUMNS: readonly Column<"order" | "customer" | "status" | "paid" | "total" | "diff" | "reason">[] = [
  { key: "order", label: "Order" },
  { key: "customer", label: "Customer" },
  { key: "status", label: "Status" },
  { key: "paid", label: "Paid", align: "right" },
  { key: "total", label: "Total", align: "right" },
  { key: "diff", label: "Difference", align: "right" },
  { key: "reason", label: "Reason" },
];

export function NeedsReviewTable({ rows }: { rows: NeedsReviewTableRow[] }) {
  const money = useFormatMoney();
  return (
    <DataTable
      pagination="client"
      pageSize={10}
      serial={false}
      columns={COLUMNS}
      rows={rows}
      rowKey={(r) => r.id}
      emptyIcon={FileSearchIcon}
      emptyMessage="Nothing to review in this range"
      renderRow={(r) => (
        <>
          <TableCell className="font-medium">
            <Link href={r.href} className="hover:underline">
              {r.deploymentId}
            </Link>
          </TableCell>
          <TableCell>{r.fullName}</TableCell>
          <TableCell>
            <OrderStatusBadge status={r.status} />
          </TableCell>
          <TableCell numeric className="text-right tabular-nums">{money(r.paid)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{money(r.total)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{money(r.diff)}</TableCell>
          <TableCell className="text-muted-foreground text-sm">{r.reason}</TableCell>
        </>
      )}
    />
  );
}

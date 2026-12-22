"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/web/link";
import { useSearchParams } from "@/lib/web/navigation";
import { TruckIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { TableCell } from "@foundry/ui/table";
import { DataTable, TonePill, type Column } from "@/components/ds";
import { labelStatusTone } from "@/lib/deliveries/label-status-tone";
import { sortRows } from "@foundry/design-system/list-sort";
import type { DayDeliveryStatusRow } from "@/lib/deliveries/day-deliveries.d1";
import type { LabelDeliveryStatus } from "@/lib/deliveries/label-status";
import { isGoingOut } from "@/lib/deliveries/label-status";
import { useTableParams } from "./use-table-params";

type Key = "customer" | "deliveryId" | "orderId" | "planName" | "mealSize" | "tiffins" | "status";

const COLUMNS: readonly Column<Key>[] = [
  { key: "customer", label: "Customer", sortable: true },
  { key: "deliveryId", label: "Delivery ID", sortable: true },
  { key: "orderId", label: "Order ID", sortable: true },
  { key: "planName", label: "Plan", sortable: true },
  { key: "mealSize", label: "Meal size", sortable: true },
  { key: "tiffins", label: "Tiffins", sortable: true, align: "right" },
  { key: "status", label: "Status", sortable: true },
];

const VALUE: Record<Key, (r: DayDeliveryStatusRow) => string | number> = {
  customer: (r) => r.customerName,
  deliveryId: (r) => r.deliveryPublicId,
  orderId: (r) => r.orderId,
  planName: (r) => r.planName,
  mealSize: (r) => r.mealSizeName,
  tiffins: (r) => r.tiffinUnits,
  status: (r) => r.status,
};

export function DeliveryStatusList({ rows }: { rows: DayDeliveryStatusRow[] }) {
  const goingOut = useSearchParams().get("out") === "1";
  const pool = useMemo(() => (goingOut ? rows.filter(isGoingOut) : rows), [rows, goingOut]);
  const [statusFilter, setStatusFilter] = useState<LabelDeliveryStatus | "all">("all");
  const { sort, pagination } = useTableParams(
    COLUMNS.map((c) => c.key),
    { column: "customer", dir: "asc" },
  );

  const statusCounts = useMemo(() => {
    const counts = new Map<LabelDeliveryStatus, number>();
    for (const r of pool) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [pool]);

  const shown = useMemo(() => {
    const filtered = statusFilter === "all" ? pool : pool.filter((r) => r.status === statusFilter);
    return sortRows(filtered, sort, (r, column) => VALUE[column](r));
  }, [pool, statusFilter, sort]);

  return (
    <DataTable
      columns={COLUMNS}
      rows={shown}
      rowKey={(r) => r.deliveryPublicId}
      sort={sort}
      search={{ keys: ["customerName", "deliveryPublicId", "orderId", "planName", "mealSizeName", "status"], placeholder: "Search deliveries..." }}
      pagination={pagination}
      filters={
        statusCounts.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant={statusFilter === "all" ? "default" : "outline"} onClick={() => setStatusFilter("all")}>
              All <span className="tabular-nums opacity-70">{pool.length}</span>
            </Button>
            {statusCounts.map(([status, n]) => (
              <Button
                key={status}
                size="sm"
                variant={statusFilter === status ? "default" : "outline"}
                onClick={() => setStatusFilter(status)}
              >
                {status} <span className="tabular-nums opacity-70">{n}</span>
              </Button>
            ))}
          </div>
        ) : undefined
      }
      emptyIcon={TruckIcon}
      emptyMessage="No tiffin deliveries for this date."
      emptySearchMessage="No deliveries match that search."
      renderRow={(row) => (
        <>
          <TableCell className="whitespace-nowrap">{row.customerName}</TableCell>
          <TableCell mono className="font-mono text-xs">
            <Link href={`/dashboard/go/${row.deliveryPublicId}`} className="hover:underline">{row.deliveryPublicId}</Link>
          </TableCell>
          <TableCell mono className="whitespace-nowrap font-mono text-xs">{row.orderId}</TableCell>
          <TableCell className="whitespace-nowrap">{row.planName}</TableCell>
          <TableCell className="whitespace-nowrap">{row.mealSizeName}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{row.tiffinUnits}</TableCell>
          <TableCell className="whitespace-nowrap">
            <DeliveryStatusBadge status={row.status} />
          </TableCell>
        </>
      )}
    />
  );
}

function DeliveryStatusBadge({ status }: { status: LabelDeliveryStatus }) {
  return <TonePill tone={labelStatusTone(status)}>{status}</TonePill>;
}

"use client";

import Link from "@/lib/web/link";
import { UsersIcon } from "lucide-react";
import { DataTable, type Column } from "@/components/ds";
import { TableCell } from "@foundry/ui/table";
import { useFormatMoney } from "@/components/app-currency";
import type { EmployeesPage } from "@/lib/analytics/pages/employees-core";
import { HoverHint } from "@/components/ds/hover-hint";

const COLUMNS: readonly Column<"rep" | "revenue" | "orders" | "renewal" | "actions" | "leads" | "converted" | "rate" | "tickets" | "resolution" | "coupons">[] = [
  { key: "rep", label: "Rep" },
  { key: "revenue", label: "Revenue owned", align: "right" },
  { key: "orders", label: "Orders owned", align: "right" },
  { key: "renewal", label: "Renewal rate", align: "right" },
  { key: "actions", label: "Actions", align: "right" },
  { key: "leads", label: "Leads worked", align: "right" },
  { key: "converted", label: "Converted", align: "right" },
  { key: "rate", label: "Conversion rate", align: "right" },
  { key: "tickets", label: "Tickets resolved", align: "right" },
  { key: "resolution", label: "Avg. resolution", align: "right" },
  { key: "coupons", label: "Rep-daily coupons", align: "right" },
];

type Row = Awaited<ReturnType<EmployeesPage["employeesTable"]>>[number];

const linked = (href: string | null, content: React.ReactNode) =>
  href ? <Link href={href} className="hover:underline">{content}</Link> : content;

export function EmployeeRollupTable({ rows }: { rows: Row[] }) {
  const money = useFormatMoney();
  return (
    <DataTable
      pagination="client"
      serial={false}
      columns={COLUMNS}
      rows={rows}
      rowKey={(r) => r.key}
      emptyIcon={UsersIcon}
      emptyMessage="No data yet."
      renderRow={(r) => (
        <>
          <TableCell className="font-medium">{linked(r.leadsHref, r.name)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{money(r.revenueOwned)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.ordersOwned}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.renewalRatePct != null ? `${r.renewalRatePct}%` : "—"}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.actions}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{linked(r.leadsHref, r.leadsWorked)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{linked(r.convertedHref, r.leadsConverted)}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.conversionRatePct}%</TableCell>
          <TableCell numeric className="text-right tabular-nums">
            <HoverHint text="Opens this rep's resolved and closed tickets, not limited to the range">
              <Link href={r.ticketsHref} className="hover:underline">
                {r.ticketsResolved}
              </Link>
            </HoverHint>
          </TableCell>
          <TableCell numeric className="text-right tabular-nums">
            {r.avgResolutionHours != null ? `${r.avgResolutionHours}h` : "—"}
          </TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.repDailyCoupons}</TableCell>
        </>
      )}
    />
  );
}

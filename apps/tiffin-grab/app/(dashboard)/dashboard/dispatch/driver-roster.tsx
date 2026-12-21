"use client";

import { UsersIcon } from "lucide-react";
import { TableCell } from "@foundry/ui/table";
import { DataTable, type Column } from "@/components/ds";
import type { DispatchRow, KnownDriver } from "@/lib/optimoroute/drivers.pure";

const COLUMNS: readonly Column<"driver" | "serial" | "stops">[] = [
  { key: "driver", label: "Driver" },
  { key: "serial", label: "Serial" },
  { key: "stops", label: "Stops today", align: "right" },
];

export function DriverRoster({ drivers, rows }: { drivers: KnownDriver[]; rows: DispatchRow[] }) {
  const stopCountBySerial = new Map<string, number>();
  for (const r of rows) {
    if (!r.routeDriverSerial) continue;
    stopCountBySerial.set(r.routeDriverSerial, (stopCountBySerial.get(r.routeDriverSerial) ?? 0) + 1);
  }

  // Guard against pre-null-fix legacy rows: a driverSerial stored as "" (rather than
  // null) before pull.ts started normalising it would collide as a duplicate React key.
  const safeDrivers = drivers.filter((d) => d.driverSerial);

  return (
    <DataTable
      pagination="client"
      columns={COLUMNS}
      rows={safeDrivers}
      rowKey={(d) => d.driverSerial}
      serial={false}
      search={{ placeholder: "Search driver…", keys: ["driverName", "driverSerial"] }}
      emptyIcon={UsersIcon}
      emptyMessage="No drivers seen on OptimoRoute routes yet."
      renderRow={(d) => (
        <>
          <TableCell className="font-medium">{d.driverName ?? d.driverSerial}</TableCell>
          <TableCell className="text-muted-foreground text-xs">{d.driverSerial}</TableCell>
          <TableCell numeric className="text-right tabular-nums">
            {stopCountBySerial.get(d.driverSerial) ?? 0}
          </TableCell>
        </>
      )}
    />
  );
}

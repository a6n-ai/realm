"use client";

import { parsePagination } from "@foundry/design-system/filters/parse-filter-state";
import { useMemo, useState, useTransition } from "react";
import Link from "@/lib/web/link";
import { useSearchParams } from "@/lib/web/navigation";
import { TruckIcon, HistoryIcon } from "lucide-react";
import { TableCell } from "@foundry/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@foundry/ui/select";
import { Button } from "@foundry/ui/button";
import {
  DataTable,
  ResponsiveDialog,
  type Column,
} from "@/components/ds";
import {
  pushDeliveryAction,
  removeDeliveryAction,
  reassignDriverAction,
  getDeliveryActivitiesAction,
} from "./actions";
import type {
  DispatchRow,
  KnownDriver,
} from "@/lib/optimoroute/drivers.pure";
import type { DeliveryActivity } from "@/lib/optimoroute/push.pure";
import { sortDispatchRows } from "./dispatch-excel";

const COLUMNS: readonly Column<"customer" | "category" | "driver" | "stop" | "actions">[] = [
  { key: "customer", label: "Customer" },
  { key: "category", label: "Category" },
  { key: "driver", label: "Driver" },
  { key: "stop", label: "Stop #", align: "right" },
  { key: "actions", label: "" },
];

const HISTORY_COLUMNS: readonly Column<"type" | "when">[] = [
  { key: "type", label: "Activity" },
  { key: "when", label: "When" },
];

export function DispatchView({
  date,
  rows,
  drivers,
}: {
  date: string;
  rows: DispatchRow[];
  drivers: KnownDriver[];
}) {
  const params = useSearchParams();
  const { page, size } = parsePagination(params);
  const [pending, startTransition] = useTransition();
  const [errorFor, setErrorFor] = useState<{
    orderNo: string;
    message: string;
  } | null>(null);
  const [driverBySerial, setDriverBySerial] = useState<
    Record<string, string | undefined>
  >(() =>
    Object.fromEntries(
      rows.map((r) => [r.orderNo, r.routeDriverSerial ?? undefined]),
    ),
  );
  // Removing a stop takes a driver off that customer's door — a single misclick shouldn't
  // do that, same reasoning RemoveControl's dialog uses for the bulk day-level removal.
  const [confirmRemove, setConfirmRemove] = useState<DispatchRow | null>(null);
  const [historyFor, setHistoryFor] = useState<DispatchRow | null>(null);
  const [history, setHistory] = useState<DeliveryActivity[] | null>(null);

  const sorted = useMemo(() => sortDispatchRows(rows), [rows]);

  function openHistory(row: DispatchRow) {
    setHistoryFor(row);
    setHistory(null);
    startTransition(async () => {
      const res = await getDeliveryActivitiesAction(row.orderNo);
      setHistory("error" in res ? [] : res.activities);
    });
  }

  function reassign(
    orderNo: string,
    driverSerial: string,
    revertTo: string | undefined,
  ) {
    setErrorFor(null);
    setDriverBySerial((prev) => ({ ...prev, [orderNo]: driverSerial }));
    startTransition(async () => {
      const result = await reassignDriverAction(orderNo, date, driverSerial);
      if ("error" in result) {
        setErrorFor({ orderNo, message: result.error });
        setDriverBySerial((prev) => ({ ...prev, [orderNo]: revertTo }));
      }
    });
  }

  function push(orderNo: string) {
    setErrorFor(null);
    startTransition(async () => {
      const result = await pushDeliveryAction(orderNo, date);
      if ("error" in result) setErrorFor({ orderNo, message: result.error });
    });
  }

  function remove(orderNo: string) {
    setErrorFor(null);
    setConfirmRemove(null);
    startTransition(async () => {
      const result = await removeDeliveryAction(orderNo, date);
      if ("error" in result) setErrorFor({ orderNo, message: result.error });
    });
  }

  return (
    <>
      <DataTable
        columns={COLUMNS}
        rows={sorted}
        rowKey={(r) => r.orderNo}
        serial={false}
        pagination={{ page, size }}
        search={{
          placeholder: "Search customer, phone, or driver…",
          keys: ["customerName", "category", "phone", "routeDriverName", "routeDriverSerial"],
        }}
        emptyIcon={TruckIcon}
        emptyMessage="No deliveries scheduled for this date."
        onRowClick={openHistory}
        renderRow={(r) => (
          <>
            <TableCell className="font-medium">
              {r.customerName}
              <Link
                href={`/dashboard/go/${r.orderNo}`}
                onClick={(e) => e.stopPropagation()}
                className="text-muted-foreground block font-mono text-xs font-normal hover:underline"
              >
                {r.orderNo}
              </Link>
              <span className="text-muted-foreground block text-xs">
                {r.coverage ?? `${r.tiffinUnits} tiffin${r.tiffinUnits === 1 ? "" : "s"}`}
              </span>
              {r.notes ? (
                <span className="text-muted-foreground block max-w-[260px] whitespace-pre-line text-xs font-normal">
                  {r.notes}
                </span>
              ) : null}
            </TableCell>
            <TableCell className="text-sm">{r.category}</TableCell>
            <TableCell onClick={(e) => e.stopPropagation()}>
              <Select
                disabled={pending}
                value={driverBySerial[r.orderNo]}
                onValueChange={(v) =>
                  reassign(r.orderNo, v, r.routeDriverSerial ?? undefined)
                }
              >
                <SelectTrigger className="h-8 w-40">
                  <SelectValue
                    placeholder={r.routeDriverName ?? "Unassigned"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {drivers.map((d) => (
                    <SelectItem key={d.driverSerial} value={d.driverSerial}>
                      {d.driverName ?? d.driverSerial}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </TableCell>
            <TableCell numeric className="text-right tabular-nums">
              {r.routeStopNumber ?? "—"}
            </TableCell>
            <TableCell onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => push(r.orderNo)}
                >
                  Push
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || r.routeSyncedAt == null}
                  onClick={() => setConfirmRemove(r)}
                >
                  Remove
                </Button>
              </div>
              {errorFor?.orderNo === r.orderNo ? (
                <p className="text-destructive mt-1 text-right text-xs">
                  {errorFor.message}
                </p>
              ) : null}
            </TableCell>
          </>
        )}
        mobileCard={(r) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{r.customerName}</p>
                <Link href={`/dashboard/go/${r.orderNo}`} onClick={(e) => e.stopPropagation()} className="text-muted-foreground font-mono text-xs hover:underline">
                  {r.orderNo}
                </Link>
              </div>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {r.routeStopNumber ?? "—"}
              </span>
            </div>
            <p className="text-muted-foreground text-xs">
              {r.coverage ?? `${r.tiffinUnits} tiffin${r.tiffinUnits === 1 ? "" : "s"}`}
            </p>
            {r.notes ? <p className="text-muted-foreground whitespace-pre-line text-xs">{r.notes}</p> : null}
            <Select
              disabled={pending}
              value={driverBySerial[r.orderNo]}
              onValueChange={(v) =>
                reassign(r.orderNo, v, r.routeDriverSerial ?? undefined)
              }
            >
              <SelectTrigger className="h-8 w-full">
                <SelectValue placeholder={r.routeDriverName ?? "Unassigned"} />
              </SelectTrigger>
              <SelectContent>
                {drivers.map((d) => (
                  <SelectItem key={d.driverSerial} value={d.driverSerial}>
                    {d.driverName ?? d.driverSerial}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                disabled={pending}
                onClick={() => push(r.orderNo)}
              >
                Push
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                disabled={pending || r.routeSyncedAt == null}
                onClick={() => setConfirmRemove(r)}
              >
                Remove
              </Button>
            </div>
            {errorFor?.orderNo === r.orderNo ? (
              <p className="text-destructive text-xs">{errorFor.message}</p>
            ) : null}
          </div>
        )}
      />
      <ResponsiveDialog
        open={confirmRemove != null}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
        title="Remove this stop?"
        description={
          confirmRemove
            ? `${confirmRemove.customerName} will be deleted from OptimoRoute for ${date}. The driver will no longer be routed to them.`
            : undefined
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setConfirmRemove(null)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => confirmRemove && remove(confirmRemove.orderNo)}
            >
              Remove
            </Button>
          </div>
        }
      >
        {null}
      </ResponsiveDialog>
      <ResponsiveDialog
        open={historyFor != null}
        onOpenChange={(open) => !open && setHistoryFor(null)}
        title={historyFor ? `${historyFor.customerName} — history` : "History"}
        description={`Push/pull activity for ${date}`}
      >
        {history == null ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : (
          <DataTable
            columns={HISTORY_COLUMNS}
            rows={history}
            rowKey={(h) => h.id}
            serial={false}
            emptyIcon={HistoryIcon}
            emptyMessage="No activity recorded for this delivery."
            renderRow={(h) => (
              <>
                <TableCell>
                  <span className="font-medium">{h.type}</span>
                  {h.note ? (
                    <span className="text-muted-foreground block text-xs">{h.note}</span>
                  ) : null}
                </TableCell>
                <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                  {new Date(h.createdAt).toLocaleString()}
                </TableCell>
              </>
            )}
          />
        )}
      </ResponsiveDialog>
    </>
  );
}

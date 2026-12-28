"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/admin/button";
import { ResponsiveDialog } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { projectedEndDate, tripsFor } from "@/lib/orders/bounded-deliveries";
import { CANCEL_ORDER_COPY } from "../cancel-order-dialog";
import { activate, cancel, startMigrated } from "./actions";
import { Input } from "@foundry/ui/admin/input";

export type MigrationProjection = {
  frequencyKey: string;
  eatingDays: DayOfWeek[];
  persons: number;
  tiffinCount: number;
  /** Next due date from WordPress's last delivery; prefills the start date. */
  startDate: string;
};

/** Same scheduling the server runs on start, so the preview matches what gets created. */
function endFor(m: MigrationProjection, startDate: string): string | null {
  if (!startDate) return null;
  try {
    return projectedEndDate({ startDate, trips: tripsFor(m.frequencyKey, m.eatingDays), persons: m.persons, targetTiffinCount: m.tiffinCount });
  } catch {
    return null;
  }
}

/** Compact staff-only activate / cancel. Per-day changes (move, swap, address) live in the Deliveries tab. */
export function ActivateCancelControls({
  orderId,
  status,
  migrated = false,
  paidPending = false,
  migration = null,
}: {
  orderId: string;
  status: string;
  migrated?: boolean;
  paidPending?: boolean;
  migration?: MigrationProjection | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [startDate, setStartDate] = useState(migration?.startDate ?? "");
  const end = migration ? endFor(migration, startDate) : null;
  const run = (fn: () => Promise<void>) =>
    start(async () => {
      await fn();
      router.refresh();
    });

  if (status === "cancelled" || status === "completed") return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {(status === "waitlisted" || (status === "pending" && paidPending)) && (
        <Button size="small" disabled={pending} onClick={() =>
            run(async () => {
              const res = await activate(orderId);
              if ("error" in res) toast.error(res.error);
            })
          }>
          Activate
        </Button>
      )}
      {status === "pending" && migrated && (
        <ResponsiveDialog
          open={startOpen}
          onOpenChange={setStartOpen}
          trigger={<Button size="small" disabled={pending}>Start migrated plan</Button>}
          title="Start this plan here"
          description="Schedules the tiffins left from WordPress, starting on this date. Stop the customer on WordPress the same day so they don't get two deliveries."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setStartOpen(false)}>
                Not yet
              </Button>
              <Button
                disabled={pending || !startDate}
                onClick={() =>
                  start(async () => {
                    const res = await startMigrated(orderId, startDate);
                    if ("error" in res) {
                      toast.error(res.error);
                      return;
                    }
                    setStartOpen(false);
                    toast.success("Plan started");
                    router.refresh();
                  })
                }
              >
                Start plan
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            <Input type="date" aria-label="First delivery date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            {migration && (
              <p className="text-muted-foreground text-sm">
                {migration.tiffinCount} tiffins{end ? `, last delivery ${humanDate(end)}` : ""}
              </p>
            )}
          </div>
        </ResponsiveDialog>
      )}
      <ResponsiveDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        trigger={
          <Button size="small" variant="error" disabled={pending}>
            Cancel order
          </Button>
        }
        title={CANCEL_ORDER_COPY.title}
        description={CANCEL_ORDER_COPY.description}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              {CANCEL_ORDER_COPY.keep}
            </Button>
            <Button
              variant="error"
              disabled={pending}
              onClick={() => {
                setConfirmCancel(false);
                run(async () => {
                  const res = await cancel(orderId);
                  if ("error" in res) toast.error(res.error);
                });
              }}
            >
              Cancel order
            </Button>
          </div>
        }
      >
        <div />
      </ResponsiveDialog>
    </div>
  );
}

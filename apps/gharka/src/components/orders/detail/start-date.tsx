import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../../lib/error-copy";
import { setStartDateFn } from "../../../lib/orders/orders.fns";
import type { OrderData } from "./parts";

/** Offered only while no delivery day has reached its cut-off; the server checks the date itself. */
export function StartDate({ data }: { data: OrderData }) {
  const router = useRouter();
  const o = data.order;
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(o.startDate);
  const [busy, setBusy] = useState(false);
  const started = o.deliveries.some((d) => data.now >= d.cutoffAt);
  if (!data.canUpdate || (o.status !== "active" && o.status !== "pending")) return null;
  if (started) return <span className="block text-xs text-muted-foreground">Cooking has started, so the start date is fixed.</span>;
  const resets = o.deliveries.some((d) => d.status === "paused" || d.addressText || d.addressId);

  async function save() {
    setBusy(true);
    try {
      const res = await setStartDateFn({ data: { id: o.id, start } });
      if (!res.ok) return toast.error(errorText(new Error(res.code)));
      toast.success("Start date saved");
      setOpen(false);
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Edit start date"
        onClick={() => {
          setStart(o.startDate);
          setOpen(true);
        }}
      >
        Edit
      </Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Change start date" description="The number of days and the price stay the same.">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <label htmlFor="ord-start" className="text-xs text-muted-foreground">
              First delivery
            </label>
            <Input id="ord-start" type="date" min={data.today} value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          {resets ? (
            <p role="alert" className="text-sm text-destructive">
              Paused days, moved days and one-day addresses will be reset.
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !start || start === o.startDate} onClick={() => void save()}>
              {resets ? "Reset days and save" : "Save"}
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </>
  );
}

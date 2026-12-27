import { Button } from "@foundry/ui/admin/button";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useState } from "react";
import { setLookoutFn } from "../../../lib/orders/orders.fns";
import { useSave } from "./edit";
import type { OrderData } from "./parts";

/** The "Look out for" flag: its banner while set, and the buttons to set, note and remove it. */
export function Lookout({ data }: { data: OrderData }) {
  const { busy, save } = useSave();
  const o = data.order;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const flag = o.lookout;
  const edit = () => {
    setNote(flag?.note ?? "");
    setOpen(true);
  };

  if (!flag && !data.canUpdate) return null;
  return (
    <>
      {flag ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-card p-4 text-sm">
          <div className="grid gap-0.5">
            <p className="font-medium">Look out for this order</p>
            {flag.note ? <p>{flag.note}</p> : null}
            <p className="text-xs text-muted-foreground">
              {`${flag.by ?? "Someone"} · ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: data.timeZone }).format(flag.at)}`}
            </p>
          </div>
          {data.canUpdate ? (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={edit}>
                Edit note
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(() => setLookoutFn({ data: { id: o.id, flag: null } }), "Flag removed")}>
                Remove flag
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div>
          <Button size="sm" variant="outline" onClick={edit}>
            Mark as look out for
          </Button>
        </div>
      )}
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Look out for" description="Staff see this on the order and in the list.">
        <div className="grid gap-3">
          <Textarea aria-label="Note" placeholder="What should staff watch for?" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save(() => setLookoutFn({ data: { id: o.id, flag: { note: note.trim() || null } } }), "Saved").then((ok) => ok && setOpen(false))}>
              Save
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </>
  );
}

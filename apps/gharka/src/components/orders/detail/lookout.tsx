import { Button } from "@foundry/ui/admin/button";
import { Note } from "@foundry/ui/admin/note";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Textarea } from "@foundry/ui/admin/textarea";
import { EyeIcon } from "lucide-react";
import { useState } from "react";
import { setLookoutFn } from "../../../lib/orders/orders.fns";
import { useSave } from "./edit";
import type { OrderData } from "./parts";

/** The note dialog behind both the header button and the banner. */
function useLookoutDialog(data: OrderData) {
  const { busy, save } = useSave();
  const o = data.order;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const edit = () => {
    setNote(o.lookout?.note ?? "");
    setOpen(true);
  };
  const remove = () => void save(() => setLookoutFn({ data: { id: o.id, flag: null } }), "Flag removed");
  const dialog = (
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
  );
  return { busy, edit, remove, dialog };
}

/** Header button that sets the "Look out for" flag, shown while there is none. */
export function LookoutButton({ data }: { data: OrderData }) {
  const { edit, dialog } = useLookoutDialog(data);
  if (data.order.lookout || !data.canUpdate) return null;
  return (
    <>
      <Button variant="outline" onClick={edit}>
        <EyeIcon />
        Look out for
      </Button>
      {dialog}
    </>
  );
}

/** The banner while the flag is set. */
export function LookoutBanner({ data }: { data: OrderData }) {
  const { busy, edit, remove, dialog } = useLookoutDialog(data);
  const flag = data.order.lookout;
  if (!flag) return null;
  return (
    <>
      <Note
        variant="warning"
        fill
        role="status"
        icon={<EyeIcon />}
        action={
          data.canUpdate ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={edit}>
                Edit note
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={remove}>
                Remove flag
              </Button>
            </div>
          ) : undefined
        }
      >
        <p className="font-medium">Look out for this order</p>
        {flag.note ? <p className="whitespace-pre-line">{flag.note}</p> : null}
        <p className="text-xs text-muted-foreground">
          {`${flag.by ?? "Someone"} \u00b7 ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: data.timeZone }).format(flag.at)}`}
        </p>
      </Note>
      {dialog}
    </>
  );
}

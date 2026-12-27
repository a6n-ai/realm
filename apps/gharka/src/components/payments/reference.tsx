import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { setReferenceFn } from "../../lib/payments/payments.fns";

export function EditReference({ paymentId, reference }: { paymentId: string; reference: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await setReferenceFn({ data: { id: paymentId, reference: value } });
      if (!res.ok) return toast.error(errorText(new Error(res.code)));
      toast.success("Reference saved");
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
        className="justify-self-start px-0"
        onClick={() => {
          setValue(reference ?? "");
          setOpen(true);
        }}
      >
        Edit reference
      </Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Payment reference">
        <div className="grid gap-3">
          <Input aria-label="Payment reference" maxLength={128} value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </>
  );
}

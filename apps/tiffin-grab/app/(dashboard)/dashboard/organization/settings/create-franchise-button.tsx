"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/web/navigation";
import { Plus } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@foundry/ui/dialog";
import { RowActionTooltipButton } from "@/components/ds";
import { createFranchise } from "@/lib/services/organizations-actions";

export function CreateFranchiseButton({
  brandOrganizationId,
  variant = "button",
}: {
  brandOrganizationId: string;
  /** "button": labeled outline button (brand detail page). "icon": tooltip icon button for a table row action. */
  variant?: "button" | "icon";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [clientCode, setClientCode] = useState("");
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={variant === "icon" ? <RowActionTooltipButton icon={Plus} label="Add franchise" /> : <Button variant="outline" size="sm" />}
        onClick={(e) => e.stopPropagation()}
      >
        {variant === "icon" ? null : "Add franchise"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New franchise</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Input placeholder="Client code" value={clientCode} onChange={(e) => setClientCode(e.target.value)} />
        </div>
        <DialogFooter>
          <Button
            disabled={pending || !name || !clientCode}
            onClick={() => {
              startTransition(async () => {
                const result = await createFranchise(brandOrganizationId, name, clientCode);
                if (!result.ok) {
                  toast.error(result.error);
                  return;
                }
                setOpen(false);
                router.refresh();
              });
            }}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

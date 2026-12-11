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
import { createClient } from "@/lib/services/organizations-actions";

export function CreateClientButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [clientCode, setClientCode] = useState("");
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<RowActionTooltipButton icon={Plus} label="Add client" />} onClick={(e) => e.stopPropagation()} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New client</DialogTitle>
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
                const result = await createClient(name, clientCode);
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

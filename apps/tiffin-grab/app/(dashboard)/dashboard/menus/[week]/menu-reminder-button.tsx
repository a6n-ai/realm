"use client";

import { useState, useTransition } from "react";
import { MailIcon } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { ResponsiveDialog } from "@/components/ds";
import { sendWeekMenuReminder } from "../actions";
import { REMINDER_AUDIENCE, toastReminderQueued } from "../reminder-toast";

export function MenuReminderButton({ weekId }: { weekId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function send() {
    setOpen(false);
    start(async () => {
      const r = await sendWeekMenuReminder(weekId);
      if ("error" in r) return void toast.error(r.error);
      toastReminderQueued(r.queued);
    });
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm" variant="outline" disabled={pending}>
          <MailIcon className="size-4" /> Send reminder
        </Button>
      }
      title="Email the menu reminder?"
      description={REMINDER_AUDIENCE}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Not now
          </Button>
          <Button disabled={pending} onClick={send}>
            Send reminder
          </Button>
        </div>
      }
    >
      <div />
    </ResponsiveDialog>
  );
}

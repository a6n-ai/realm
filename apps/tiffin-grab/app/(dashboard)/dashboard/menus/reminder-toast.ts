import { toast } from "@foundry/ui/toast";

export const REMINDER_AUDIENCE =
  "Every customer with an active or paused plan gets a link to pick this week's meals. Anyone who already got it for this week is skipped, as are unsubscribed addresses.";

export function toastReminderQueued(queued: number) {
  toast.success(queued > 0 ? `Reminder queued for ${queued} customers` : "Everyone already has this week's reminder", {
    description: "Track it under Notifications → Templates → Weekly menu reminder.",
  });
}

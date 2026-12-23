import { setDateParams, type WithUrlDates } from "@/lib/dates/range-params";

/** Same four buckets as the notification analytics cards. Delivered and skipped are both status `sent`. */
export const NOTIFICATION_OUTCOMES = ["delivered", "skipped", "failed", "inflight"] as const;
export type NotificationOutcome = (typeof NOTIFICATION_OUTCOMES)[number];

export function parseNotificationOutcome(value: string | undefined): NotificationOutcome | null {
  return NOTIFICATION_OUTCOMES.find((o) => o === value) ?? null;
}

export function notificationLogsHref(
  sp: { from?: string; to?: string } & WithUrlDates,
  outcome?: NotificationOutcome,
): string {
  const qs = new URLSearchParams();
  setDateParams(qs, sp);
  if (outcome) qs.set("outcome", outcome);
  const s = qs.toString();
  return s ? `/dashboard/notifications/logs?${s}` : "/dashboard/notifications/logs";
}

import { notificationOutbox } from "@/db/schema";
import type { AnalyticsStatCardItem } from "@/components/dashboard/stat-cards";
import { requirePagePermission } from "@/lib/auth/guards";
import { epochBoundsWhere, withDefaultMonth } from "@/lib/list/default-month";
import { notificationLogsHref } from "@/lib/notifications/outcome";
import { getChannelCounts, getNotificationBuckets, getStatusCounts, type NotificationBuckets } from "./notifications.service";

/** The card fields the page uses, as plain data so a server function can send them. */
export type NotificationStatItem = Pick<AnalyticsStatCardItem, "label" | "value" | "hint" | "href" | "badge" | "badgeTone" | "tone">;

export type NotificationAnalytics = {
  items: NotificationStatItem[];
  channels: { channel: string; n: number }[];
  statuses: { status: string; n: number }[];
};

/** The four stat cards of the notification analytics page, shared by the Next page and the TanStack route. */
export function notificationStatItems(v: NotificationBuckets, sp: Record<string, string | undefined>): NotificationStatItem[] {
  const basis = "by queued date";
  const href = notificationLogsHref(sp);
  // In flight is folded into the Total card's hint to keep the row at four.
  return [
    {
      label: "Total queued",
      value: v.total,
      hint: `${v.inFlight} still in flight · ${basis}`,
      href,
      badge: "Queued",
      badgeTone: "neutral",
    },
    {
      label: "Delivered",
      value: v.sent,
      hint: `Sent with a message · ${basis}`,
      href: notificationLogsHref(sp, "delivered"),
      badge: "Sent",
      badgeTone: "ok",
    },
    {
      label: "Skipped (no template)",
      value: v.skipped,
      hint: `Marked sent without a message, no template · ${basis}`,
      href: notificationLogsHref(sp, "skipped"),
      badge: "Skipped",
      badgeTone: "neutral",
    },
    {
      label: "Failed",
      value: v.failed,
      hint: `Send failed · ${basis}`,
      href: notificationLogsHref(sp, "failed"),
      tone: v.failed > 0 ? "warn" : undefined,
      badge: "Failed",
      badgeTone: v.failed > 0 ? "warn" : "neutral",
    },
  ];
}

/** Everything the page shows, behind the permission check: nothing is queried for a caller who may not read notifications. */
export async function notificationAnalytics(search: Record<string, string | undefined>): Promise<NotificationAnalytics> {
  await requirePagePermission({ notification: ["read"] });
  const sp = await withDefaultMonth(search);
  const where = epochBoundsWhere(notificationOutbox.createdAt, sp);
  const [buckets, channels, statuses] = await Promise.all([getNotificationBuckets(where), getChannelCounts(where), getStatusCounts(where)]);
  return { items: notificationStatItems(buckets, sp), channels, statuses };
}

import { z } from "zod";
import { notificationAnalytics } from "@/lib/analytics/notification-analytics-view";
import { guardedFn } from "./guarded.fns";

// notificationAnalytics checks the same permission again before any query: the Next page and this function share it.
export const loadNotificationAnalytics = guardedFn(
  {
    name: "loadNotificationAnalytics",
    permission: { notification: ["read"] },
    validate: (raw) => z.record(z.string(), z.string().optional()).parse(raw),
  },
  (search) => notificationAnalytics(search),
);

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { notificationAnalytics } from "@/lib/analytics/notification-analytics-view";

// A server function is a public endpoint: notificationAnalytics checks the permission itself, before any query.
export const loadNotificationAnalytics = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw))
  .handler(({ data }) => notificationAnalytics(data));

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { notificationAnalytics } from "@/lib/analytics/notification-analytics-view";
import { guard } from "./guarded";

export const loadNotificationAnalytics = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return notificationAnalytics(data);
  });

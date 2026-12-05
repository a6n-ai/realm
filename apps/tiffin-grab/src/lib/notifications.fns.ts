import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { notificationActivityPageData } from "@/lib/notifications/activity.page-data";
import { loadNotificationLogs, loadSuppressedAddresses, suppressionSummary } from "@/lib/notifications/logs-query";
import { bulkTemplatesPageData, templateListPageData, templatePageData } from "@/lib/notifications/templates.page-data";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadTemplates = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const [list, bulk] = await Promise.all([templateListPageData(data), bulkTemplatesPageData()]);
    return { list, bulk };
  });

export const loadTemplate = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const template = await templatePageData(data);
    if (!template) notFound();
    return template;
  });

export const loadSendLogs = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return loadNotificationLogs(data);
  });

export const loadActivityLog = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return notificationActivityPageData(data);
  });

export const loadUnsubscribed = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const [summary, table] = await Promise.all([suppressionSummary(), loadSuppressedAddresses(data)]);
    return { summary, table };
  });

import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { withDefaultMonth } from "@/lib/list/default-month";
import { campaignButtonsData, campaignDetail, campaignListPageData, campaignRuns, campaignSesQuota, findCampaign } from "@/lib/notifications/campaigns.page-data";
import { contactListPageData, contactListsPageData } from "@/lib/notifications/contact-lists.page-data";
import { contactListStats } from "@/lib/notifications/lists";
import { loadNotificationLogs } from "@/lib/notifications/logs-query";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadCampaigns = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const [table, buttons] = await Promise.all([campaignListPageData(data), campaignButtonsData(data.emailGroup)]);
    return { table, buttons };
  });

export const loadSesQuota = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ notification: ["read"] });
  return campaignSesQuota();
});

export const loadCampaign = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ id: z.string(), query: z.record(z.string(), z.string().optional()) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const row = await findCampaign(data.id);
    if (!row) notFound();
    const detail = await campaignDetail(row);
    // A draft shows the editor: it has neither runs nor logs.
    const [runs, logs] = await Promise.all([
      detail.isSystem ? campaignRuns(row.id) : [],
      detail.sendable ? null : loadNotificationLogs(data.query, { campaignId: row.id }),
    ]);
    return { detail, runs, logs };
  });

export const loadContactLists = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const [stats, table] = await Promise.all([contactListStats(await withDefaultMonth(data)), contactListsPageData(data)]);
    return { stats, table };
  });

export const loadContactList = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const list = await contactListPageData(data);
    if (!list) notFound();
    return list;
  });

export const loadContactListImport = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ notification: ["read"] });
  return null;
});

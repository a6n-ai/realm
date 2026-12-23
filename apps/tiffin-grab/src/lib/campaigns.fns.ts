import { createServerFn } from "@tanstack/react-start";
import { notFound } from "@/lib/web/navigation";
import { z } from "zod";
import { withDefaultMonth } from "@/lib/wire/list-dates.d1";
import { campaignButtonsData, campaignDetail, campaignListPageData, campaignRuns, campaignSesQuota, contactListPageData, contactListStats, contactListsPageData, findCampaign, loadNotificationLogs } from "@/lib/wire/notification-pages.d1";
import { guard } from "./guarded";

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

import { createServerFn } from "@tanstack/react-start";
import { notFound } from "@/lib/web/navigation";
import { z } from "zod";
import { campaignDetail, campaignListPageData, campaignRuns, campaignSesQuota, contactListPageData, contactListsPageData, findCampaign, loadNotificationLogs } from "@/lib/wire/notification-pages.d1";
import { createLogger } from "@foundry/commons/logger";
import { guard } from "./guarded";

const log = createLogger("campaign-pages");

const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadCampaigns = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return { table: await campaignListPageData(data) };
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

/** The lists live in Relay. When it does not answer, the page says so and offers a retry instead of failing whole. */
async function fromRelay<T>(work: () => Promise<T>) {
  try {
    return { ok: true as const, data: await work() };
  } catch (err) {
    log.error({ err }, "contact lists could not be read from Relay");
    return { ok: false as const };
  }
}

export const loadContactLists = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return fromRelay(async () => contactListsPageData(data));
  });

export const loadContactList = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ id: z.string(), after: z.string().optional(), q: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const list = await fromRelay(() => contactListPageData(data.id, data));
    if (list.ok && !list.data) notFound();
    return list as { ok: false } | { ok: true; data: NonNullable<Extract<typeof list, { ok: true }>["data"]> };
  });

export const loadContactListImport = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ notification: ["read"] });
  return null;
});

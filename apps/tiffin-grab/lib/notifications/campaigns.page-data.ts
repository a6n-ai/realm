import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { columnResolver, conditionToSql } from "@foundry/database";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { createLogger } from "@foundry/commons/logger";
import { getSesSendQuota } from "@relay/email";
import { buildUnsubscribeUrl, campaignBrandColumn, campaignFromLine, withPreviewFooter } from "@relay/engine";
import type { AudienceValue } from "@relay/engine/ui/audience-builder";
import { db } from "@/db/client";
import { campaign, campaignContent, campaignTables, customerGroups, messageSuppression, notificationOutbox } from "@/db/schema";
import { findCustomerGroup, syncAllGroupContactLists } from "@/lib/customer-groups/customer-groups.service";
import { withListDates } from "@/lib/list/default-month";
import { campaignConfig } from "@/lib/notifications/campaign-config";
import { campaignSender } from "@/lib/notifications/campaign-sender";
import { notificationTables } from "@/lib/notifications/tables";
import { awsRegion } from "@/lib/runtime/env";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { CAMPAIGNS_SPEC } from "./list-specs";
import { CAMPAIGN_SORT_COLUMNS, listCampaigns, listContactListChoices, type CampaignSortColumn } from "./lists";

const log = createLogger("campaign-page");

export async function campaignListPageData(search: Record<string, string | undefined>) {
  const sp = await withListDates(search);
  const sort: SortState<CampaignSortColumn> = parseSort(sp, CAMPAIGN_SORT_COLUMNS, { column: "createdAt", dir: "desc" });
  const { condition, page } = parseFilterState(CAMPAIGNS_SPEC, sp);
  const filter = conditionToSql(condition, columnResolver({ name: campaign.name, status: campaign.status, createdAt: campaign.createdAt }));
  const [{ rows, total }, lists, { timezone }] = await Promise.all([
    listCampaigns({ filter, sort, size: page.size, offset: pageOffset(page.page, page.size) }),
    listContactListChoices(),
    getAppSettings(),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, channels: r.channels as string[], counts: (r.counts ?? {}) as Record<string, number> })),
    sort,
    total,
    page: page.page,
    size: page.size,
    lists,
    timeZone: timezone,
  };
}

export async function campaignButtonsData(groupId: string | undefined) {
  const presetGroup = groupId ? await findCustomerGroup(groupId) : null;
  return { presetGroup, groupMissing: Boolean(groupId) && !presetGroup };
}

/** SES account limits. Best-effort: a missing ses:GetAccount permission or unset region shows nothing. */
export async function campaignSesQuota() {
  const quota = await getSesSendQuota({ region: awsRegion() }).catch(() => null);
  if (!quota) return null;
  const { sentLast24Hours, max24HourSend, maxSendRate, productionAccessEnabled } = quota;
  return { sentLast24Hours, max24HourSend, maxSendRate, productionAccessEnabled };
}

/** Holds the internal id: for the server only. */
export async function findCampaign(publicId: string) {
  const [row] = await db
    .select({
      id: campaign.id,
      publicId: campaign.publicId,
      brand: campaignBrandColumn(campaignTables)!,
      name: campaign.name,
      channels: campaign.channels,
      status: campaign.status,
      audience: campaign.audience,
      counts: campaign.counts,
      sentAt: campaign.sentAt,
      systemKey: campaign.systemKey,
    })
    .from(campaign)
    .where(eq(campaign.publicId, publicId));
  return row ?? null;
}

export async function campaignDetail(row: NonNullable<Awaited<ReturnType<typeof findCampaign>>>) {
  // A system campaign is re-run, never sent once: no send/retrigger lifecycle,
  // and its content stays editable as the template for the next run.
  const isSystem = row.systemKey != null;
  const sendable = !isSystem && (row.status === "draft" || row.status === "scheduled");
  // Delivery sends each row once; failed rows wait here for an admin to retry.
  const failedCount = await db.$count(
    notificationTables.notificationOutbox,
    and(eq(notificationTables.notificationOutbox.campaignId, row.id), eq(notificationTables.notificationOutbox.status, "failed")),
  );
  let failedGroups: string[] = [];
  try {
    failedGroups = await syncAllGroupContactLists();
  } catch (e) {
    log.error({ err: e }, "customer group list catch-up failed");
  }
  const staleGroupNames = failedGroups.length
    ? (await db.select({ name: customerGroups.name }).from(customerGroups).where(inArray(customerGroups.publicId, failedGroups))).map((g) => g.name)
    : [];
  const [content, lists, { timezone }, unsubscribes] = await Promise.all([
    db
      .select({
        channel: campaignContent.channel,
        locale: campaignContent.locale,
        subject: campaignContent.subject,
        body: campaignContent.body,
        html: campaignContent.html,
        text: campaignContent.text,
        revision: campaignContent.revision,
        providerTemplateId: campaignContent.providerTemplateId,
        attachments: campaignContent.attachments,
      })
      .from(campaignContent)
      .where(eq(campaignContent.campaignId, row.id)),
    listContactListChoices(),
    getAppSettings(),
    db
      .select({ address: messageSuppression.address, createdAt: messageSuppression.createdAt })
      .from(messageSuppression)
      .where(eq(messageSuppression.campaignId, row.id))
      .orderBy(desc(messageSuppression.createdAt)),
  ]);
  const config = await campaignConfig();
  const brandFrom = campaignSender(row.brand);
  const footer = config
    ? {
        url: buildUnsubscribeUrl(config.unsubscribe.baseUrl, config.unsubscribe.secret, "preview@example.com"),
        sender: brandFrom?.name ?? config.sender.name,
        address: config.sender.postalAddress,
      }
    : undefined;
  return {
    publicId: row.publicId,
    brand: row.brand,
    name: row.name,
    channels: row.channels as string[],
    status: row.status,
    audience: row.audience as AudienceValue,
    counts: (row.counts ?? {}) as Record<string, number>,
    sentAt: row.sentAt,
    isSystem,
    sendable,
    failedCount,
    staleGroupNames,
    content,
    previewContent: footer ? withPreviewFooter(content, footer) : content,
    lists,
    timeZone: timezone,
    from: brandFrom ? `${brandFrom.name} <${brandFrom.email}>` : campaignFromLine(config),
    footer,
    unsubscribes,
  };
}

export type CampaignDetail = Awaited<ReturnType<typeof campaignDetail>>;

/**
 * A system campaign's runs, read back from the dedupe key runSystemCampaign
 * writes (`cmp:<campaign>:<kind>:<key>:<user>:<channel>`) — no run table needed.
 * kind is "week" (bulk send, key = week start) or "manual" (one customer, key = time).
 */
export async function campaignRuns(campaignId: bigint) {
  const kind = sql<string>`split_part(${notificationOutbox.dedupeKey}, ':', 3)`;
  const key = sql<string>`split_part(${notificationOutbox.dedupeKey}, ':', 4)`;
  return db
    .select({
      kind,
      key,
      started: sql<number>`min(${notificationOutbox.createdAt})`.mapWith(Number),
      recipients: sql<number>`count(*)`.mapWith(Number),
      sent: sql<number>`count(*) filter (where ${notificationOutbox.status} = 'sent')`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${notificationOutbox.status} = 'failed')`.mapWith(Number),
      opened: sql<number>`count(${notificationOutbox.openedAt})`.mapWith(Number),
    })
    .from(notificationOutbox)
    .where(sql`${notificationOutbox.campaignId} = ${campaignId}`)
    .groupBy(kind, key)
    .orderBy(sql`min(${notificationOutbox.createdAt}) desc`)
    .limit(100);
}

export type CampaignRun = Awaited<ReturnType<typeof campaignRuns>>[number];

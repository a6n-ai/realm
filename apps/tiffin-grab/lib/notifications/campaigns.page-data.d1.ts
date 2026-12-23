import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { columnResolver, conditionToSql } from "@foundry/database";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { createLogger } from "@foundry/commons/logger";
import { getSesSendQuota } from "@relay/email";
import { buildUnsubscribeUrl, campaignFromLine, withPreviewFooter } from "@relay/engine";
import type { AudienceValue } from "@relay/engine/ui/audience-builder";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { findCustomerGroup } from "@/lib/customer-groups/customer-groups.service.d1";
import { syncAllGroupContactLists } from "@/lib/customer-groups/group-lists.d1";
import { withListDatesD1 } from "@/lib/list/default-month.d1";
import { campaignConfig } from "@/lib/notifications/campaign-config.d1";
import { campaignSender } from "@/lib/notifications/campaign-sender";
import { awsRegion } from "@/lib/runtime/env";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { CAMPAIGNS_SPEC } from "./list-specs";
import { CAMPAIGN_SORT_COLUMNS, listCampaigns, listContactListChoices, type CampaignSortColumn } from "./lists.d1";

const log = createLogger("campaign-page");

export async function campaignListPageData(db: Db, search: Record<string, string | undefined>, now = Date.now()) {
  const { timezone } = await getAppSettingsD1(db, now);
  const sp = withListDatesD1(search, timezone, now);
  const sort: SortState<CampaignSortColumn> = parseSort(sp, CAMPAIGN_SORT_COLUMNS, { column: "createdAt", dir: "desc" });
  const { condition, page } = parseFilterState(CAMPAIGNS_SPEC, sp);
  const filter = conditionToSql(condition, columnResolver({ name: s.campaign.name, status: s.campaign.status, createdAt: s.campaign.createdAt }, "sqlite"));
  const [{ rows, total }, lists] = await Promise.all([
    listCampaigns(db, { filter, sort, size: page.size, offset: pageOffset(page.page, page.size) }),
    listContactListChoices(db),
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

export async function campaignButtonsData(db: Db, groupId: string | undefined) {
  const presetGroup = groupId ? await findCustomerGroup(db, groupId) : null;
  return { presetGroup, groupMissing: Boolean(groupId) && !presetGroup };
}

/** SES account limits. Best-effort: a missing ses:GetAccount permission or unset region shows nothing. */
export async function campaignSesQuota() {
  const quota = await getSesSendQuota({ region: awsRegion() }).catch(() => null);
  if (!quota) return null;
  const { sentLast24Hours, max24HourSend, maxSendRate, productionAccessEnabled } = quota;
  return { sentLast24Hours, max24HourSend, maxSendRate, productionAccessEnabled };
}

export async function findCampaign(db: Db, id: string) {
  const [row] = await db
    .select({
      id: s.campaign.id,
      publicId: s.campaign.id,
      brand: s.campaign.brand,
      name: s.campaign.name,
      channels: s.campaign.channels,
      status: s.campaign.status,
      audience: s.campaign.audience,
      counts: s.campaign.counts,
      sentAt: s.campaign.sentAt,
      systemKey: s.campaign.systemKey,
    })
    .from(s.campaign)
    .where(eq(s.campaign.id, id));
  return row ?? null;
}

export async function campaignDetail(db: Db, row: NonNullable<Awaited<ReturnType<typeof findCampaign>>>, now = Date.now()) {
  // A system campaign is re-run, never sent once: no send/retrigger lifecycle,
  // and its content stays editable as the template for the next run.
  const isSystem = row.systemKey != null;
  const sendable = !isSystem && (row.status === "draft" || row.status === "scheduled");
  // Delivery sends each row once; failed rows wait here for an admin to retry.
  const failedCount = await db.$count(s.notificationOutbox, and(eq(s.notificationOutbox.campaignId, row.id), eq(s.notificationOutbox.status, "failed")));
  let failedGroups: string[] = [];
  try {
    failedGroups = await syncAllGroupContactLists(db);
  } catch (e) {
    log.error({ err: e }, "customer group list catch-up failed");
  }
  const staleGroupNames = failedGroups.length
    ? (await db.select({ name: s.customerGroups.name }).from(s.customerGroups).where(inArray(s.customerGroups.id, failedGroups))).map((g) => g.name)
    : [];
  const [content, lists, { timezone }, unsubscribes] = await Promise.all([
    db
      .select({
        channel: s.campaignContent.channel,
        locale: s.campaignContent.locale,
        subject: s.campaignContent.subject,
        body: s.campaignContent.body,
        html: s.campaignContent.html,
        text: s.campaignContent.text,
        revision: s.campaignContent.revision,
        providerTemplateId: s.campaignContent.providerTemplateId,
        attachments: s.campaignContent.attachments,
      })
      .from(s.campaignContent)
      .where(eq(s.campaignContent.campaignId, row.id)),
    listContactListChoices(db),
    getAppSettingsD1(db, now),
    db
      .select({ address: s.messageSuppression.address, createdAt: s.messageSuppression.createdAt })
      .from(s.messageSuppression)
      .where(eq(s.messageSuppression.campaignId, row.id))
      .orderBy(desc(s.messageSuppression.createdAt)),
  ]);
  const config = await campaignConfig(db);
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
    from: brandFrom ? `${brandFrom.name} <${brandFrom.email}>` : campaignFromLine(config as never),
    footer,
    unsubscribes,
  };
}

export type CampaignDetail = Awaited<ReturnType<typeof campaignDetail>>;

/**
 * A system campaign's runs, read back from the dedupe key runSystemCampaign
 * writes (`cmp:<campaign>:<kind>:<key>:<user>:<channel>`) — no run table needed.
 * kind is "week" (bulk send, key = week start) or "manual" (one customer, key = time).
 * Ids carry no colon, so the n-th field is found with nested instr/substr.
 */
const after = (expr: ReturnType<typeof sql>) => sql`substr(${expr}, instr(${expr}, ':') + 1)`;
const field = (expr: ReturnType<typeof sql>) => sql`substr(${expr}, 1, instr(${expr}, ':') - 1)`;
export async function campaignRuns(db: Db, campaignId: string) {
  const o = s.notificationOutbox;
  const k = sql`${o.dedupeKey}`;
  const fromKind = after(after(k)); // kind:key:user:channel
  const kind = sql<string>`${field(fromKind)}`;
  const key = sql<string>`${field(after(fromKind))}`;
  return db
    .select({
      kind,
      key,
      started: sql<number>`min(${o.createdAt})`.mapWith(Number),
      recipients: sql<number>`count(*)`.mapWith(Number),
      sent: sql<number>`count(*) filter (where ${o.status} = 'sent')`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${o.status} = 'failed')`.mapWith(Number),
      opened: sql<number>`count(${o.openedAt})`.mapWith(Number),
    })
    .from(o)
    .where(eq(o.campaignId, campaignId))
    .groupBy(kind, key)
    .orderBy(sql`min(${o.createdAt}) desc`)
    .limit(100);
}

export type CampaignRun = Awaited<ReturnType<typeof campaignRuns>>[number];

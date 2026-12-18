import type { SortState } from "@foundry/design-system/list-sort";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { parseFilterState } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { columnResolver, conditionToSql } from "@foundry/database";
import { and, count, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { withExplicitDatesD1, withListDatesD1 } from "@/lib/list/default-month.d1";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { relayRpc } from "@/lib/relay/client";
import { emailViaRelay } from "@/lib/runtime/env";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { LOGS_SPEC, SUPPRESSED_SPEC } from "./list-specs";
import { notificationOutcomeWhere, parseNotificationOutcome } from "./outcome.d1";
import {
  clearableKind,
  relayRow,
  summarizeSuppressions,
  toBlockQuery,
  type LogSortColumn,
  type NotificationLogRow,
  type SuppressedAddressRow,
  type SuppressedSortColumn,
} from "./logs-query.pure";

export * from "./logs-query.pure";
export { LOGS_SPEC, SUPPRESSED_SPEC };

const SORT_COL = {
  time: s.notificationOutbox.createdAt,
  event: s.notificationOutbox.event,
  channel: s.notificationOutbox.channel,
  recipient: s.users.email,
  status: s.notificationOutbox.status,
} as const;

/** Serves the Logs page (`?campaignId=` deep link) and a campaign's own Logs tab (`campaignId` pinned). */
export async function loadNotificationLogs(
  db: Db,
  sp: Record<string, string | undefined>,
  opts: { campaignId?: string; now?: number } = {},
): Promise<{ rows: NotificationLogRow[]; sort: SortState<LogSortColumn>; total: number; page: number; size: number }> {
  const { timezone } = await getAppSettingsD1(db, opts.now);
  const dated = withListDatesD1(sp, timezone, opts.now);
  const sort: SortState<LogSortColumn> = parseSort(dated, ["time", "event", "channel", "recipient", "status"], { column: "time", dir: "desc" });
  const { condition, page } = parseFilterState(LOGS_SPEC, dated);
  const o = s.notificationOutbox;

  const facetWhere = conditionToSql(
    condition,
    columnResolver({
      status: o.status,
      channel: o.channel,
      event: o.event,
      createdAt: o.createdAt,
      email: s.users.email,
      recipientEmail: o.recipientEmail,
      lastError: o.lastError,
      providerMessageId: o.providerMessageId,
    }, "sqlite"),
  );
  // Deep-link from a campaign's detail page: a plain id filter carried in the URL when this is the standalone Logs page.
  const linkedCampaignId = opts.campaignId ?? (dated.campaignId?.trim() || undefined);
  const outcome = parseNotificationOutcome(dated.outcome);
  const where = and(facetWhere, linkedCampaignId ? eq(o.campaignId, linkedCampaignId) : undefined, outcome ? notificationOutcomeWhere(outcome) : undefined);

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        publicId: o.id,
        event: o.event,
        channel: o.channel,
        status: o.status,
        attempts: o.attempts,
        providerMessageId: o.providerMessageId,
        lastError: o.lastError,
        createdAt: o.createdAt,
        email: s.users.email,
        recipientEmail: o.recipientEmail,
        deliveredAt: o.deliveredAt,
        openedAt: o.openedAt,
        clickedAt: o.clickedAt,
        bouncedAt: o.bouncedAt,
        complainedAt: o.complainedAt,
        delayedAt: o.delayedAt,
        rejectedAt: o.rejectedAt,
        renderFailedAt: o.renderFailedAt,
      })
      .from(o)
      .leftJoin(s.users, eq(s.users.id, o.recipientId))
      .where(where)
      .orderBy(...pageOrderD1(sort.dir, SORT_COL[sort.column], o.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ n: count() }).from(o).leftJoin(s.users, eq(s.users.id, o.recipientId)).where(where),
  ]);

  return { rows, sort, total: Number(totalRow?.n ?? 0), page: page.page, size: page.size };
}

const SUPPRESSION_SORT_COL = {
  time: s.messageSuppression.createdAt,
  address: s.messageSuppression.address,
  scope: s.messageSuppression.scope,
  reason: s.messageSuppression.reason,
} as const;

export async function loadSuppressedAddresses(
  db: Db,
  sp: Record<string, string | undefined>,
  now?: number,
): Promise<{ rows: SuppressedAddressRow[]; sort: SortState<SuppressedSortColumn>; total: number; page: number; size: number }> {
  // All time by default: this is a do-not-mail list, not a month of activity.
  const sort: SortState<SuppressedSortColumn> = parseSort(sp, ["time", "address", "scope", "reason"], { column: "time", dir: "desc" });
  const { timezone } = await getAppSettingsD1(db, now);
  const { condition, page } = parseFilterState(SUPPRESSED_SPEC, withExplicitDatesD1(sp, timezone));
  if (emailViaRelay()) {
    const { rows, total } = await relayRpc().listSuppressions(toBlockQuery(condition, page, sort));
    return { rows: rows.map(relayRow), sort, total, page: page.page, size: page.size };
  }
  const m = s.messageSuppression;
  const where = conditionToSql(
    condition,
    columnResolver({ scope: m.scope, reason: m.reason, createdAt: m.createdAt, address: m.address, source: m.source }, "sqlite"),
  );
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        publicId: m.id,
        address: m.address,
        channel: m.channel,
        scope: m.scope,
        reason: m.reason,
        createdAt: m.createdAt,
        source: m.source,
        campaignPublicId: s.campaign.id,
        campaignName: s.campaign.name,
      })
      .from(m)
      .leftJoin(s.campaign, eq(s.campaign.id, m.campaignId))
      .where(where)
      .orderBy(...pageOrderD1(sort.dir, SUPPRESSION_SORT_COL[sort.column], m.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db.select({ n: count() }).from(m).where(where),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, clearable: clearableKind(r.reason) !== null })),
    sort,
    total: Number(totalRow?.n ?? 0),
    page: page.page,
    size: page.size,
  };
}

export async function suppressionSummary(db: Db, now = Date.now()) {
  if (emailViaRelay()) return relayRpc().suppressionSummary();
  // ponytail: loads every row's reason + time; switch to a grouped SQL count if the table passes ~50k rows.
  const rows = await db.select({ reason: s.messageSuppression.reason, createdAt: s.messageSuppression.createdAt }).from(s.messageSuppression);
  return summarizeSuppressions(rows, now);
}

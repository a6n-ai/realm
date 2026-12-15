import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, desc, eq, gte, inArray, like, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { csvCell } from "@/lib/csv-cell";
import { formatEpoch } from "@/lib/format/datetime";
import { chunks, commit, type Stmt } from "@/lib/menu/batch.d1";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { grantCreditStmts, grantedUserIds } from "@/lib/wallet/wallet.d1";

/**
 * D1 customer groups. Left out because they write Relay's own tables (contact lists, campaigns), which are not in this database:
 * syncGroupContactList, syncGroupsForUser, pruneAwardedLists, syncAllGroupContactLists, staleGroupsForCampaign, emailGroup and
 * emailAwardedMembers. Relay does those through its API; the pieces that touch THIS database are here (`emailableMembers`,
 * `claimGroupContactList`, `recordEmailAction`, `coinsAction`).
 */

const newGroupId = makePublicId("cgg");
const newMemberId = makePublicId("cgm");
const newActionId = makePublicId("cga");
const SLICE = 500;
const IDS_PER_STMT = 1000;

export type GroupEffects = {
  now?: number;
  /** After a member change: keep the group's Relay contact list in step. Returns a warning to show; must not throw. */
  syncList?: (groupId: string) => Promise<string | undefined>;
  /** Revenue and order dates per customer id (the payout-candidate query is PG-bound). */
  payoutStats?: (userIds: string[]) => Promise<Map<string, { revenue: string; firstOrderDate: string | null; lastTiffin: string | null }>>;
  /** The wallet ceiling (Coin Rate page); null is unlimited. */
  walletCap?: () => Promise<number | null>;
  /** Campaigns whose audience includes the group's contact list (Relay owns them). */
  campaignsTargeting?: (contactListPublicId: string) => Promise<{ publicId: string; name: string; status: string; createdAt: number; scheduledAt: number | null; sentAt: number | null }[]>;
};

export type LastAction = { kind: string; createdAt: number };
export type CustomerGroupRow = { publicId: string; name: string; createdAt: number; createdBy: string | null; memberCount: number; lastAction: LastAction | null };
export type GroupMember = {
  publicId: string; name: string | null; email: string | null; phone: string | null; notifyEmail: boolean;
  /** Current wallet balance in coins (lapsed holds excluded). */
  coins: number; revenue: string; firstOrderDate: string | null; lastTiffin: string | null;
};
export type GroupActionRow = { publicId: string; kind: string; params: Record<string, unknown>; result: Record<string, unknown>; createdAt: number; createdBy: string | null };
export type EpochRange = { from: number; to: number };

/** wallet_ledger.sourceId of a saved-group grant to one customer: `grant:<action id>:<user id>`. */
export const grantSourceId = (actionId: string, userId: string) => `grant:${actionId}:${userId}`;

async function groupById(db: Db, id: string) {
  const [g] = await db.select().from(s.customerGroups).where(eq(s.customerGroups.id, id));
  if (!g) throw new ValidationError("Group not found");
  return g;
}

/**
 * Groups are global (no organization column), so the customers in them are what gets scoped: staff add, read, email and pay only the
 * customers `visible` reaches. Which of `userIds` those are.
 */
async function visibleOf(db: Db, userIds: string[], visible: Visible): Promise<Set<string>> {
  const out = new Set<string>();
  for (const slice of chunks(userIds)) {
    const rows = await db.all<{ id: string }>(sql`SELECT u.id FROM users u WHERE u.id IN (${sql.join(slice.map((u) => sql`${u}`), sql`, `)}) AND ${customerVisible(sql`u.id`, visible)}`);
    for (const r of rows) out.add(r.id);
  }
  return out;
}

async function assertAllVisible(db: Db, userIds: string[], visible: Visible): Promise<void> {
  if ((await visibleOf(db, userIds, visible)).size !== userIds.length) throw new ValidationError("Some of these customers can't be used");
}

const recount = (db: Db, groupId: string) =>
  db.update(s.customerGroups).set({ memberCount: sql`(select count(*) from coin_grant_group_members where group_id = ${groupId})` } as never).where(eq(s.customerGroups.id, groupId));

/** Members in INSERT OR IGNORE statements fed by one JSON list each (the 100-param limit would allow 90 rows). */
const memberInserts = (db: Db, groupId: string, userIds: string[], actorId: string | null, at: number): Stmt[] =>
  chunks(userIds, IDS_PER_STMT).map((slice) => ({
    sql: `INSERT OR IGNORE INTO coin_grant_group_members (id, created_at, created_by, group_id, user_id)
          SELECT json_extract(j.value, '$[0]'), ?1, ?2, ?3, json_extract(j.value, '$[1]') FROM json_each(?4) j`,
    params: [at, actorId, groupId, JSON.stringify(slice.map((u) => [newMemberId(), u]))],
  }));

/** The group and every member in one batch: no group with half its members. */
export async function createCustomerGroup(
  db: Db,
  input: { name: string; filters: Record<string, unknown>; userIds: string[] },
  actorId: string | null,
  visible: Visible,
  fx: GroupEffects = {},
): Promise<{ publicId: string; warning?: string }> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) throw new ValidationError("Pick at least one customer");
  await assertAllVisible(db, userIds, visible);
  const at = fx.now ?? Date.now();
  const id = newGroupId();
  await commit(db, [
    db.insert(s.customerGroups).values({ id, name: input.name, filters: input.filters, memberCount: userIds.length, createdBy: actorId, updatedBy: actorId, createdAt: at, updatedAt: at } as never),
    ...memberInserts(db, id, userIds, actorId, at),
  ], () => new ValidationError("Customer group could not be saved"));
  return { publicId: id, warning: await fx.syncList?.(id) };
}

export async function addGroupMembers(db: Db, groupId: string, userIds: string[], visible: Visible, fx: GroupEffects = {}): Promise<{ warning?: string }> {
  const g = await groupById(db, groupId);
  const ids = [...new Set(userIds)];
  await assertAllVisible(db, ids, visible);
  await commit(db, [...memberInserts(db, g.id, ids, null, fx.now ?? Date.now()), recount(db, g.id)], () => new ValidationError("Members could not be added"));
  return { warning: await fx.syncList?.(groupId) };
}

export async function removeGroupMember(db: Db, groupId: string, userId: string, visible: Visible, fx: GroupEffects = {}): Promise<{ warning?: string }> {
  const g = await groupById(db, groupId);
  await assertAllVisible(db, [userId], visible);
  await commit(db, [db.delete(s.customerGroupMembers).where(and(eq(s.customerGroupMembers.groupId, g.id), eq(s.customerGroupMembers.userId, userId))), recount(db, g.id)], () => new ValidationError("Member could not be removed"));
  return { warning: await fx.syncList?.(groupId) };
}

const creator = alias(s.users, "creator");
const lastKind = (g: AnyColumn) => sql<string | null>`(select a.kind from customer_group_actions a where a.group_id = ${g} order by a.created_at desc, a.rowid desc limit 1)`;
const lastAt = (g: AnyColumn) => sql<number | null>`(select a.created_at from customer_group_actions a where a.group_id = ${g} order by a.created_at desc, a.rowid desc limit 1)`;

const groupQuery = (db: Db) =>
  db.select({
    id: s.customerGroups.id, publicId: s.customerGroups.id, name: s.customerGroups.name, createdAt: s.customerGroups.createdAt, createdBy: creator.name,
    memberCount: s.customerGroups.memberCount, filters: s.customerGroups.filters, contactListPublicId: s.customerGroups.contactListPublicId,
    lastKind: lastKind(s.customerGroups.id), lastAt: lastAt(s.customerGroups.id),
  }).from(s.customerGroups).leftJoin(creator, eq(creator.id, s.customerGroups.createdBy));

type RawGroup = Awaited<ReturnType<typeof groupQuery>>[number];
function toRow({ lastKind: k, lastAt: a, id: _id, filters: _f, contactListPublicId: _c, ...r }: RawGroup): CustomerGroupRow {
  return { ...r, lastAction: k && a != null ? { kind: k, createdAt: Number(a) } : null };
}

export async function listCustomerGroups(db: Db, page: { page: number; size: number; range?: EpochRange; q?: string }): Promise<{ rows: CustomerGroupRow[]; total: number }> {
  const term = page.q?.trim();
  const where = and(
    page.range ? and(gte(s.customerGroups.createdAt, page.range.from), lte(s.customerGroups.createdAt, page.range.to)) : undefined,
    term ? like(s.customerGroups.name, `%${term}%`) : undefined,
  );
  const [rows, [t]] = await Promise.all([
    groupQuery(db).where(where).orderBy(desc(s.customerGroups.createdAt), sql`${s.customerGroups}.rowid desc`).limit(page.size).offset(pageOffset(page.page, page.size)),
    db.select({ n: sql<number>`cast(count(*) as integer)` }).from(s.customerGroups).where(where),
  ]);
  return { rows: rows.map(toRow), total: t!.n };
}

export async function searchCustomerGroups(db: Db, q: string): Promise<{ publicId: string; name: string; memberCount: number }[]> {
  const term = q.trim();
  return db.select({ publicId: s.customerGroups.id, name: s.customerGroups.name, memberCount: s.customerGroups.memberCount }).from(s.customerGroups)
    .where(term ? like(s.customerGroups.name, `%${term}%`) : undefined).orderBy(desc(s.customerGroups.createdAt), sql`${s.customerGroups}.rowid desc`).limit(20);
}

export async function findCustomerGroup(db: Db, id: string): Promise<{ publicId: string; name: string; memberCount: number } | null> {
  const [row] = await db.select({ publicId: s.customerGroups.id, name: s.customerGroups.name, memberCount: s.customerGroups.memberCount }).from(s.customerGroups).where(eq(s.customerGroups.id, id));
  return row ?? null;
}

async function groupsInRange(db: Db, r: EpochRange): Promise<{ groups: number; members: number }> {
  const [row] = await db.select({ groups: sql<number>`cast(count(*) as integer)`, members: sql<number>`cast(coalesce(sum(${s.customerGroups.memberCount}), 0) as integer)` })
    .from(s.customerGroups).where(and(gte(s.customerGroups.createdAt, r.from), lte(s.customerGroups.createdAt, r.to)));
  return row!;
}

// grant:<action>:<user> -> <action>; the legacy rows carried the group id in that segment.
const REST = sql`substr(${s.walletLedger.sourceId}, 7)`;
const grantActionId = sql<string>`CASE WHEN instr(${REST}, ':') > 0 THEN substr(${REST}, 1, instr(${REST}, ':') - 1) ELSE ${REST} END`;
const legacyGroup = alias(s.customerGroups, "legacy_group");
const grantGroupName = sql<string | null>`coalesce(${s.customerGroups.name}, ${legacyGroup.name})`;
const grantGroupId = sql<string | null>`coalesce(${s.customerGroups.id}, ${legacyGroup.id})`;
const giver = alias(s.users, "giver");

/** Wallet -> Give coins cards: every manual_broadcast credit created inside the range. */
export async function giveCoinsStats(db: Db, r: EpochRange) {
  const [[g], { groups }] = await Promise.all([
    db.select({
      coins: sql<number>`cast(coalesce(sum(${s.walletLedger.coins}), 0) as integer)`,
      customers: sql<number>`count(distinct ${s.walletLedger.userId})`,
      grants: sql<number>`count(distinct case when ${s.walletLedger.sourceId} like 'grant:%' then ${grantActionId} else ${s.walletLedger.sourceId} end)`,
    }).from(s.walletLedger).where(and(eq(s.walletLedger.sourceType, "manual_broadcast"), eq(s.walletLedger.direction, "credit"), gte(s.walletLedger.createdAt, r.from), lte(s.walletLedger.createdAt, r.to))),
    groupsInRange(db, r),
  ]);
  return { coinsGiven: g!.coins, customersRewarded: g!.customers, grants: g!.grants, groups, avgCoinsPerCustomer: g!.customers ? g!.coins / g!.customers : 0 };
}

export type GiveSortColumn = "when" | "customer" | "coins" | "type" | "group" | "givenBy" | "memo";
export type GiveHistoryFilters = {
  q?: string;
  /** `group` = a saved-group grant (`grant:%`), `one` = one customer / renewals page (`broadcast:%`). */
  type?: "group" | "one";
  givenBy?: string;
  /** Customer group id (group grants only). */
  group?: string;
  range?: EpochRange;
  sort: { column: GiveSortColumn; dir: "asc" | "desc" };
  page: { page: number; size: number };
};

export async function giveHistoryRows(db: Db, f: GiveHistoryFilters) {
  const term = f.q?.trim();
  const where = and(
    eq(s.walletLedger.sourceType, "manual_broadcast"),
    eq(s.walletLedger.direction, "credit"),
    f.range ? and(gte(s.walletLedger.createdAt, f.range.from), lte(s.walletLedger.createdAt, f.range.to)) : undefined,
    f.type === "group" ? like(s.walletLedger.sourceId, "grant:%") : f.type === "one" ? like(s.walletLedger.sourceId, "broadcast:%") : undefined,
    f.givenBy ? eq(giver.id, f.givenBy) : undefined,
    f.group ? or(eq(s.customerGroups.id, f.group), eq(legacyGroup.id, f.group)) : undefined,
    term ? or(like(s.users.name, `%${term}%`), like(s.users.email, `%${term}%`)) : undefined,
  );
  const order: Record<GiveSortColumn, AnyColumn | SQL> = {
    when: s.walletLedger.createdAt, customer: s.users.email, coins: s.walletLedger.coins, type: s.walletLedger.sourceId, group: grantGroupName, givenBy: giver.name, memo: s.walletLedger.memo,
  };
  const joined = <T>(qb: T) => (qb as any)
    .leftJoin(s.users, eq(s.users.id, s.walletLedger.userId))
    .leftJoin(giver, eq(giver.id, s.walletLedger.createdBy))
    .leftJoin(s.customerGroupActions, and(like(s.walletLedger.sourceId, "grant:%"), eq(s.customerGroupActions.id, grantActionId)))
    .leftJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupActions.groupId))
    .leftJoin(legacyGroup, and(like(s.walletLedger.sourceId, "grant:%"), eq(legacyGroup.id, grantActionId)));
  const [rows, [t]] = await Promise.all([
    joined(db.select({
      publicId: s.walletLedger.id, createdAt: s.walletLedger.createdAt, coins: s.walletLedger.coins, memo: s.walletLedger.memo, sourceId: s.walletLedger.sourceId,
      customerPublicId: s.users.id, customerName: s.users.name, customerEmail: s.users.email, givenBy: giver.name, groupName: grantGroupName, groupPublicId: grantGroupId,
    }).from(s.walletLedger).$dynamic()).where(where).orderBy(...pageOrderD1(f.sort.dir, order[f.sort.column], s.walletLedger.id)).limit(f.page.size).offset(pageOffset(f.page.page, f.page.size)) as Promise<{
      publicId: string; createdAt: number; coins: number; memo: string | null; sourceId: string; customerPublicId: string | null; customerName: string | null; customerEmail: string | null; givenBy: string | null; groupName: string | null; groupPublicId: string | null;
    }[]>,
    joined(db.select({ total: sql<number>`cast(count(*) as integer)` }).from(s.walletLedger).$dynamic()).where(where) as Promise<{ total: number }[]>,
  ]);
  return {
    total: t!.total,
    rows: rows.map((r) => ({
      publicId: r.publicId, createdAt: r.createdAt, coins: r.coins, memo: r.memo, customer: r.customerName || r.customerEmail || "—", customerPublicId: r.customerPublicId,
      type: r.sourceId.startsWith("grant:") ? ("group" as const) : ("one" as const), group: r.groupName, groupPublicId: r.groupPublicId, givenBy: r.givenBy,
    })),
  };
}

export async function giveFilterOptions(db: Db) {
  const [givers, groups] = await Promise.all([
    db.selectDistinct({ value: giver.id, label: giver.name }).from(s.walletLedger).innerJoin(giver, eq(giver.id, s.walletLedger.createdBy)).where(eq(s.walletLedger.sourceType, "manual_broadcast")).orderBy(giver.name),
    db.select({ value: s.customerGroups.id, label: s.customerGroups.name }).from(s.customerGroups).orderBy(s.customerGroups.name).limit(200),
  ]);
  return { givers, groups };
}

export async function customerGroupStats(db: Db, r: EpochRange, { wallet }: { wallet: boolean }) {
  const [{ groups, members }, [a]] = await Promise.all([
    groupsInRange(db, r),
    db.select({
      actions: sql<number>`cast(count(*) as integer)`,
      coins: sql<number>`cast(coalesce(sum(case when ${s.customerGroupActions.kind} = 'coins' then coalesce(json_extract(${s.customerGroupActions.params}, '$.coins'), 0) * coalesce(json_extract(${s.customerGroupActions.result}, '$.awarded'), json_array_length(json_extract(${s.customerGroupActions.result}, '$.awardedUserIds')), 0) else 0 end), 0) as integer)`,
      emails: sql<number>`cast(coalesce(sum(case when ${s.customerGroupActions.kind} = 'email' then 1 else 0 end), 0) as integer)`,
    }).from(s.customerGroupActions).where(and(gte(s.customerGroupActions.createdAt, r.from), lte(s.customerGroupActions.createdAt, r.to))),
  ]);
  return { groups, members, actions: a!.actions, coinsViaGroups: wallet ? a!.coins : 0, emailsSent: a!.emails };
}

async function memberDetails(db: Db, groupId: string, perms: { wallet: boolean; finance: boolean }, visible: Visible, fx: GroupEffects): Promise<GroupMember[]> {
  const base = await db.select({ id: s.users.id, publicId: s.users.id, name: s.users.name, email: s.users.email, phone: s.users.phone, notifyEmail: s.users.notifyEmail })
    .from(s.customerGroupMembers).innerJoin(s.users, eq(s.users.id, s.customerGroupMembers.userId)).where(and(eq(s.customerGroupMembers.groupId, groupId), customerVisible(sql`${s.users.id}`, visible))).orderBy(s.users.name);
  // Revenue/first order/last tiffin come from the payout stats; members who never ordered are absent there, so they fall back to blanks.
  const stats = (await fx.payoutStats?.(base.map((u) => u.id))) ?? new Map();
  const coins = perms.wallet && base.length ? await balances(db, base.map((u) => u.id), fx.now ?? Date.now()) : new Map<string, number>();
  return base.map(({ id, ...u }) => {
    const st = stats.get(id);
    return { ...u, coins: coins.get(id) ?? 0, revenue: perms.finance ? (st?.revenue ?? "0") : "0", firstOrderDate: st?.firstOrderDate ?? null, lastTiffin: st?.lastTiffin ?? null };
  });
}

/** Spendable coins per customer: a live hold counts against the balance, a lapsed one does not. */
async function balances(db: Db, userIds: string[], now: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const slice of chunks(userIds)) {
    const rows = await db.all<{ user_id: string; bal: number }>(sql`
      SELECT user_id, cast(coalesce(sum(CASE WHEN direction = 'credit' THEN coins ELSE -coins END), 0) AS integer) AS bal
      FROM wallet_ledger WHERE user_id IN (${sql.join(slice.map((u) => sql`${u}`), sql`, `)}) AND created_at <= ${now} AND (reserved_until IS NULL OR reserved_until > ${now}) GROUP BY user_id`);
    for (const r of rows) out.set(r.user_id, r.bal);
  }
  return out;
}

export async function getCustomerGroup(db: Db, id: string, perms: { wallet: boolean; finance: boolean }, visible: Visible, fx: GroupEffects = {}): Promise<{
  group: CustomerGroupRow & { filters: Record<string, unknown>; contactListPublicId: string | null };
  members: GroupMember[];
} | null> {
  const [row] = await groupQuery(db).where(eq(s.customerGroups.id, id));
  if (!row) return null;
  const members = await memberDetails(db, row.id, perms, visible, fx);
  // The count shown is of the members this viewer may see, never the whole group's.
  return { group: { ...toRow(row), memberCount: members.length, filters: row.filters, contactListPublicId: row.contactListPublicId }, members };
}

// Revenue is finance data: the column is written only when the caller holds finance:read.
export async function groupMembersCsv(db: Db, groupId: string, perms: { finance: boolean }, visible: Visible, fx: GroupEffects = {}): Promise<string> {
  const detail = await getCustomerGroup(db, groupId, { wallet: false, finance: perms.finance }, visible, fx);
  if (!detail) throw new ValidationError("Group not found");
  const lines = [
    ["Name", "Email", "Phone", ...(perms.finance ? ["Revenue"] : []), "Ordering since", "Last tiffin"],
    ...detail.members.map((m) => [m.name, m.email, m.phone, ...(perms.finance ? [m.revenue] : []), m.firstOrderDate, m.lastTiffin]),
  ];
  return lines.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const GIVE_TYPE_LABEL = { group: "Group grant", one: "One customer" } as const;

/** Grant history as CSV, same filters/sort as the Give coins table. Pages the list query (capped) so an oversized export fails instead of truncating quietly. */
export async function giveHistoryCsv(db: Db, f: Omit<GiveHistoryFilters, "page">, timezone: string): Promise<{ ok: true; csv: string } | { ok: false; error: string }> {
  const pageSize = 100;
  const maxPages = 200;
  const lines: string[][] = [["When", "Customer", "Coins", "Type", "Group", "Given by", "Memo"]];
  for (let page = 0; page < maxPages; page++) {
    const batch = await giveHistoryRows(db, { ...f, page: { page, size: pageSize } });
    for (const r of batch.rows) {
      lines.push([formatEpoch(r.createdAt, { mode: "datetime", timeZone: timezone }), r.customer, String(r.coins), GIVE_TYPE_LABEL[r.type], r.group ?? "", r.givenBy ?? "Not recorded", r.memo ?? ""]);
    }
    if (lines.length - 1 >= batch.total) break;
    if (batch.rows.length === 0 || page === maxPages - 1) return { ok: false, error: "The list is too large to export here. Narrow the filters and try again." };
  }
  return { ok: true, csv: lines.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n" };
}

/** Coins given counts every coins action, legacy backfilled ones included. */
export function groupStats(detail: { members: GroupMember[] }, actions: GroupActionRow[], { wallet }: { wallet: boolean }) {
  // New actions store counts (`awarded`); backfilled ones carry the id list.
  const count = (a: GroupActionRow) => (typeof a.result.awarded === "number" ? a.result.awarded : Array.isArray(a.result.awardedUserIds) ? a.result.awardedUserIds.length : 0);
  const last = actions[0] ?? null;
  return {
    members: detail.members.length,
    emailOn: detail.members.filter((m) => m.notifyEmail && m.email).length,
    coinsGiven: !wallet ? 0 : actions.filter((a) => a.kind === "coins").reduce((n, a) => n + (Number(a.params.coins) || 0) * count(a), 0),
    actionsRun: actions.length,
    lastAction: last ? { kind: last.kind, createdAt: last.createdAt } : null,
  };
}

// Coin actions carry coin amounts and awarded customers: viewers without wallet:read never get them.
export async function listGroupActions(db: Db, groupId: string, { wallet }: { wallet: boolean }, fx: GroupEffects = {}): Promise<GroupActionRow[]> {
  const rows = await listAllGroupActions(db, groupId, fx);
  return wallet ? rows : rows.filter((a) => a.kind !== "coins");
}

async function listAllGroupActions(db: Db, groupId: string, fx: GroupEffects): Promise<GroupActionRow[]> {
  const g = await groupById(db, groupId);
  const actions: GroupActionRow[] = await db.select({
    publicId: s.customerGroupActions.id, kind: s.customerGroupActions.kind, params: s.customerGroupActions.params, result: s.customerGroupActions.result,
    createdAt: s.customerGroupActions.createdAt, createdBy: creator.name,
  }).from(s.customerGroupActions).leftJoin(creator, eq(creator.id, s.customerGroupActions.createdBy)).where(eq(s.customerGroupActions.groupId, g.id))
    .orderBy(desc(s.customerGroupActions.createdAt), sql`${s.customerGroupActions}.rowid desc`);
  if (!g.contactListPublicId || !fx.campaignsTargeting) return actions;

  // Campaigns created straight from the audience picker leave no action row. An email action already names its campaign, so those are skipped.
  const recorded = new Set(actions.map((a) => a.result.campaignPublicId).filter((x) => typeof x === "string"));
  const fromCampaigns: GroupActionRow[] = (await fx.campaignsTargeting(g.contactListPublicId))
    .filter((c) => !recorded.has(c.publicId))
    .map((c) => ({ publicId: c.publicId, kind: "campaign", params: { name: c.name, status: c.status }, result: { campaignPublicId: c.publicId }, createdAt: Number(c.sentAt ?? c.scheduledAt ?? c.createdAt), createdBy: null }));
  return [...actions, ...fromCampaigns].sort((a, b) => b.createdAt - a.createdAt);
}

/** Past this many eligible members the action row keeps counts only: a capped-id list that long would crowd D1's statement size. */
const CAPPED_IDS_MAX_MEMBERS = IDS_PER_STMT;

/**
 * The credits and the coin action are ONE batch. The wallet cap is checked inside each credit statement (grantCreditStmts), so a balance
 * that moves mid-grant never pushes a wallet past it; the action row is the batch's last statement and computes its own result from the
 * ledger rows that landed: `{ awarded, capped, cappedUserIds }`. Awarded ids are never stored (a group past ~3000 members would exceed D1's
 * statement size): they are the ledger rows with source_id `grant:<actionId>:<userId>`. `cappedUserIds` is filled only for groups of up to
 * CAPPED_IDS_MAX_MEMBERS eligible members, else it is [] and only the count is known. Not idempotent across calls: a second call is a second grant.
 */
export async function giveGroupCoins(
  db: Db,
  groupId: string,
  input: { coins: number; memo?: string; /** A client-made id for this press: a retry or double submit returns the first outcome and pays nobody twice. */ requestId?: string },
  actorId: string | null,
  visible: Visible,
  fx: GroupEffects = {},
): Promise<{ actionPublicId: string; awarded: number; capped: number }> {
  if (!Number.isInteger(input.coins) || input.coins <= 0) throw new ValidationError("Coins must be at least 1");
  const g = await groupById(db, groupId);
  const memo = input.memo?.trim() || null;
  // Only members this staff member can see are paid; the rest of a shared group are left alone, not named.
  const members = (await db.select({ userId: s.customerGroupMembers.userId }).from(s.customerGroupMembers).where(eq(s.customerGroupMembers.groupId, g.id))).map((r) => r.userId);
  const seen = await visibleOf(db, members, visible);
  const userIds = members.filter((u) => seen.has(u));
  if (userIds.length === 0) throw new ValidationError("Group has no members");

  const at = fx.now ?? Date.now();
  const cap = (await fx.walletCap?.()) ?? null;
  if (input.requestId !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(input.requestId)) throw new ValidationError("Invalid request id");
  const actionId = input.requestId ? `cga_${input.requestId}` : newActionId();
  const prior = async () => {
    const [a] = await db.select({ result: s.customerGroupActions.result, groupId: s.customerGroupActions.groupId }).from(s.customerGroupActions).where(eq(s.customerGroupActions.id, actionId));
    if (!a) return null;
    if (a.groupId !== g.id) throw new ValidationError("Invalid request id");
    const r = a.result as { awarded: number; capped: number };
    return { actionPublicId: actionId, awarded: r.awarded, capped: r.capped };
  };
  if (input.requestId) {
    const done = await prior();
    if (done) return done;
  }
  const prefix = grantSourceId(actionId, "");
  const landed = `source_type = 'manual_broadcast' AND source_id >= ?8 AND source_id < ?9`;
  const stmts: Stmt[] = [
    ...grantCreditStmts({ userIds, coins: input.coins, memo: memo ?? "Manual customer payout", actorId, at, cap, prefix }),
    {
      sql: `INSERT INTO customer_group_actions (id, created_at, updated_at, created_by, updated_by, group_id, kind, params, result)
            SELECT ?1, ?2, ?2, ?3, ?3, ?4, 'coins', ?5,
              json_object('awarded', n.a, 'capped', ?6 - n.a,
                'cappedUserIds', json(coalesce((SELECT json_group_array(value) FROM json_each(?7) WHERE value NOT IN (SELECT user_id FROM wallet_ledger WHERE ${landed})), '[]')))
            FROM (SELECT count(*) AS a FROM wallet_ledger WHERE ${landed}) n`,
      params: [actionId, at, actorId, g.id, JSON.stringify({ coins: input.coins, memo }), userIds.length, JSON.stringify(userIds.length <= CAPPED_IDS_MAX_MEMBERS ? userIds : []), prefix, `${prefix.slice(0, -1)};`],
    },
  ];
  try {
    await commit(db, stmts, () => new ValidationError("Coins could not be given"));
  } catch (e) {
    // Two presses with one request id raced: the loser's batch rolled back whole on the action's primary key, so the winner's outcome is the answer.
    const done = input.requestId ? await prior() : null;
    if (done) return done;
    throw e;
  }
  const [a] = await db.select({ result: s.customerGroupActions.result }).from(s.customerGroupActions).where(eq(s.customerGroupActions.id, actionId));
  const r = a!.result as { awarded: number; capped: number };
  return { actionPublicId: actionId, awarded: r.awarded, capped: r.capped };
}

/** Who was paid is read from the ledger; actions backfilled from Postgres still carry their own id list. */
export async function coinsAction(db: Db, actionId: string) {
  const [a] = await db.select().from(s.customerGroupActions).where(and(eq(s.customerGroupActions.id, actionId), eq(s.customerGroupActions.kind, "coins")));
  if (!a) throw new ValidationError("Action not found");
  const r = a.result as { awardedUserIds?: string[]; cappedUserIds?: string[] };
  const awarded = r.awardedUserIds ?? (await grantedUserIds(db, grantSourceId(actionId, "")));
  return { action: a, awarded, capped: r.cappedUserIds ?? [] };
}

export async function getCoinsActionMembers(db: Db, actionId: string, visible: Visible): Promise<{ publicId: string; name: string | null; email: string | null; status: "awarded" | "capped" }[]> {
  const { awarded, capped } = await coinsAction(db, actionId);
  const all = [...awarded, ...capped];
  if (all.length === 0) return [];
  const seen = await visibleOf(db, all, visible);
  const ids = all.filter((u) => seen.has(u));
  if (ids.length === 0) return [];
  const rows = (await Promise.all(chunks(ids).map((c) => db.select({ id: s.users.id, publicId: s.users.id, name: s.users.name, email: s.users.email }).from(s.users).where(inArray(s.users.id, c))))).flat()
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  const awardedSet = new Set(awarded);
  return rows.map(({ id, ...u }) => ({ ...u, status: awardedSet.has(id) ? ("awarded" as const) : ("capped" as const) }));
}

/** Members a Relay contact-list sync should hold: opted in, with an email, not deleted. */
export async function emailableMembers(db: Db, groupId: string, visible: Visible): Promise<{ name: string | null; email: string }[]> {
  const rows = await db.select({ name: s.users.name, email: s.users.email, notifyEmail: s.users.notifyEmail })
    .from(s.customerGroupMembers).innerJoin(s.users, eq(s.users.id, s.customerGroupMembers.userId))
    .where(and(eq(s.customerGroupMembers.groupId, groupId), ne(s.users.status, "deleted"), customerVisible(sql`${s.users.id}`, visible)));
  return rows.filter((u) => u.notifyEmail && u.email?.trim()).map((u) => ({ name: u.name, email: u.email!.trim() }));
}

/** Compare-and-set the group's Relay list id: false when a concurrent sync already claimed it (the loser discards its list). */
export async function claimGroupContactList(db: Db, groupId: string, expected: string | null, listPublicId: string): Promise<boolean> {
  const claimed = await db.update(s.customerGroups).set({ contactListPublicId: listPublicId } as never)
    .where(and(eq(s.customerGroups.id, groupId), expected ? eq(s.customerGroups.contactListPublicId, expected) : sql`${s.customerGroups.contactListPublicId} is null`)).returning({ id: s.customerGroups.id });
  return claimed.length > 0;
}

export async function recordEmailAction(db: Db, groupId: string, params: Record<string, unknown>, campaignPublicId: string, actorId: string | null): Promise<void> {
  await db.insert(s.customerGroupActions).values({ id: newActionId(), groupId, kind: "email", params, result: { campaignPublicId }, createdBy: actorId, updatedBy: actorId } as never);
}

/** Coupon form saves the group with the coupon; this only records the one `discount` action for a newly attached group. A failure is the caller's to log. */
export async function recordCouponGroupAction(db: Db, groupId: string, couponCode: string, actorId: string | null): Promise<void> {
  await db.insert(s.customerGroupActions).values({ id: newActionId(), groupId, kind: "discount", params: { couponCode }, result: {}, createdBy: actorId, updatedBy: actorId } as never);
}

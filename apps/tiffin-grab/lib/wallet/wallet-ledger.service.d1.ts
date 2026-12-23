import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import type { SortState } from "@foundry/design-system/list-sort";
import { and, eq, gte, isNotNull, isNull, like, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

const SORT_COL = {
  time: s.walletLedger.createdAt,
  user: s.users.email,
  event: s.walletLedger.eventType,
  source: s.walletLedger.sourceType,
  coins: s.walletLedger.coins,
  order: s.orders.id,
  memo: s.walletLedger.memo,
} as const;

export type WalletSortColumn = keyof typeof SORT_COL;

const unexpiredSql = (now: number) => sql`(${s.walletLedger.reservedUntil} is null or ${s.walletLedger.reservedUntil} > ${now})`;
const earnedCoinsSql = sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'credit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`;
const spentCoinsSql = sql<number>`cast(coalesce(sum(case when ${s.walletLedger.direction} = 'debit' then ${s.walletLedger.coins} else 0 end), 0) as integer)`;

// grant:<action>:<user> -> <action>; the legacy rows carried the group id in that segment.
const REST = sql`substr(${s.walletLedger.sourceId}, 7)`;
const grantActionId = sql<string>`case when instr(${REST}, ':') > 0 then substr(${REST}, 1, instr(${REST}, ':') - 1) else ${REST} end`;
const legacyGroup = alias(s.customerGroups, "legacy_group");
const grantGroupName = sql<string | null>`coalesce(${s.customerGroups.name}, ${legacyGroup.name})`;
const grantGroupPublicId = sql<string | null>`coalesce(${s.customerGroups.id}, ${legacyGroup.id})`;
const actor = alias(s.users, "actor");

// An entry tied to an order belongs to that order's client; only entries with no order follow the customer's membership.
const entryVisible = (visible: Visible) =>
  visible === "all"
    ? undefined
    : or(
        and(isNotNull(s.walletLedger.orderId), orgScope(s.orders.organizationId, visible)),
        and(isNull(s.walletLedger.orderId), customerVisible(sql`${s.walletLedger.userId}`, visible)),
      );

export async function walletLedgerStats(
  db: Db,
  visible: Visible,
  range: { from: number; to: number } = { from: 0, to: Number.MAX_SAFE_INTEGER },
  now = Date.now(),
) {
  if (noVisibleOrgs(visible)) return { agg: { earned: 0, spent: 0, entries: 0, wallets: 0 } };
  const [agg] = await db
    .select({
      earned: earnedCoinsSql,
      spent: spentCoinsSql,
      entries: sql<number>`cast(count(*) as integer)`,
      wallets: sql<number>`count(distinct ${s.walletLedger.userId})`,
    })
    .from(s.walletLedger)
    .leftJoin(s.orders, eq(s.orders.id, s.walletLedger.orderId))
    .where(and(
      unexpiredSql(now),
      entryVisible(visible),
      gte(s.walletLedger.createdAt, range.from),
      lte(s.walletLedger.createdAt, range.to),
    ));
  return { agg: agg! };
}

export async function walletLedgerRows(
  db: Db,
  visible: Visible,
  { q, userId, sourceType, direction, range, sort, page }: {
    q?: string;
    userId?: string;
    range?: { from: number; to: number };
    sourceType?: string;
    direction?: "credit" | "debit";
    sort: SortState<WalletSortColumn>;
    page: { page: number; size: number };
  },
  now = Date.now(),
) {
  if (noVisibleOrgs(visible)) return { rows: [], total: 0 };
  const pattern = q ? `%${q}%` : undefined;
  const search: SQL | undefined = pattern
    ? or(
        sql`lower(${s.walletLedger.memo}) like lower(${pattern})`,
        sql`lower(${s.users.email}) like lower(${pattern})`,
        sql`lower(${s.walletLedger.eventType}) like lower(${pattern})`,
        sql`lower(${s.walletLedger.sourceType}) like lower(${pattern})`,
        sql`lower(${s.orders.id}) like lower(${pattern})`,
      )
    : undefined;

  const where = and(
    unexpiredSql(now),
    entryVisible(visible),
    search,
    userId ? eq(s.walletLedger.userId, userId) : undefined,
    sourceType ? eq(s.walletLedger.sourceType, sourceType) : undefined,
    direction ? eq(s.walletLedger.direction, direction) : undefined,
    range ? and(gte(s.walletLedger.createdAt, range.from), lte(s.walletLedger.createdAt, range.to)) : undefined,
  );

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        publicId: s.walletLedger.id,
        createdAt: s.walletLedger.createdAt,
        direction: s.walletLedger.direction,
        eventType: s.walletLedger.eventType,
        sourceType: s.walletLedger.sourceType,
        coins: s.walletLedger.coins,
        memo: s.walletLedger.memo,
        email: s.users.email,
        userPublicId: s.users.id,
        groupName: grantGroupName,
        groupPublicId: grantGroupPublicId,
        orderPublicId: s.orders.id,
        actorName: actor.name,
      })
      .from(s.walletLedger)
      .leftJoin(s.users, eq(s.users.id, s.walletLedger.userId))
      .leftJoin(s.orders, eq(s.orders.id, s.walletLedger.orderId))
      .leftJoin(actor, eq(actor.id, s.walletLedger.createdBy))
      .leftJoin(s.customerGroupActions, and(like(s.walletLedger.sourceId, "grant:%"), eq(s.customerGroupActions.id, grantActionId)))
      .leftJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupActions.groupId))
      .leftJoin(legacyGroup, and(like(s.walletLedger.sourceId, "grant:%"), eq(legacyGroup.id, grantActionId)))
      .where(where)
      .orderBy(...pageOrderD1(sort.dir, SORT_COL[sort.column], s.walletLedger.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(s.walletLedger)
      .leftJoin(s.users, eq(s.users.id, s.walletLedger.userId))
      .leftJoin(s.orders, eq(s.orders.id, s.walletLedger.orderId))
      .leftJoin(s.customerGroupActions, and(like(s.walletLedger.sourceId, "grant:%"), eq(s.customerGroupActions.id, grantActionId)))
      .leftJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupActions.groupId))
      .leftJoin(legacyGroup, and(like(s.walletLedger.sourceId, "grant:%"), eq(legacyGroup.id, grantActionId)))
      .where(where),
  ]);
  return { rows, total };
}

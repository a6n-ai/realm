import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { STAFF_ROLES } from "@/lib/roles";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { pageOrder } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { and, eq, exists, gte, inArray, isNull, lt, lte, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

const customer = alias(s.users, "customer");
const searchUser = alias(s.users, "search_user");
const searchOrder = alias(s.orders, "search_order");

const SORT_COL = {
  code: s.coupons.code,
  amount: s.coupons.valueAmount,
  created: s.coupons.createdAt,
  expires: s.coupons.expiresAt,
} as const;

export type StaffCodeSortColumn = keyof typeof SORT_COL;
export const STAFF_CODE_SORT_COLUMNS = Object.keys(SORT_COL) as StaffCodeSortColumn[];
export type StaffCodeKind = "rep_code" | "rep_daily";

const couponLiveSql = (now: number) =>
  and(
    eq(s.coupons.active, true),
    or(isNull(s.coupons.startsAt), lte(s.coupons.startsAt, now)),
    or(isNull(s.coupons.expiresAt), gte(s.coupons.expiresAt, now)),
  );

const couponExpiredSql = (now: number) => and(eq(s.coupons.active, true), lt(s.coupons.expiresAt, now));

function epochBoundsWhere(col: AnyColumn, sp: { from?: string; to?: string }): SQL | undefined {
  const n = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const a = n(sp.from);
  const b = n(sp.to);
  if (a != null && b != null) return and(gte(col, Math.min(a, b)), lte(col, Math.max(a, b)));
  if (a != null) return gte(col, a);
  if (b != null) return lte(col, b);
  return undefined;
}

function memberVisible(userId: SQL, visible: Visible): SQL | undefined {
  if (visible === "all") return undefined;
  if (visible.length === 0) return sql`1 = 0`;
  if (visible.length > 90) return sql`exists (select 1 from member vm where vm.user_id = ${userId} and vm.organization_id in (select value from json_each(${JSON.stringify(visible)})))`;
  const orgs = sql.join(visible.map((o) => sql`${o}`), sql`, `);
  return sql`exists (select 1 from member vm where vm.user_id = ${userId} and vm.organization_id in (${orgs}))`;
}

function couponScope(visible: Visible): SQL | undefined {
  if (visible === "all") return undefined;
  if (visible.length === 0) return sql`1 = 0`;
  const byOrg = visible.length > 90
    ? sql`${s.coupons.organizationId} in (select value from json_each(${JSON.stringify(visible)}))`
    : orgScope(s.coupons.organizationId, visible);
  return or(byOrg, and(isNull(s.coupons.organizationId), memberVisible(sql`${s.users.id}`, visible)));
}

export async function listCodeIssuers(db: Db, visible: Visible) {
  if (noVisibleOrgs(visible)) return [];
  return db
    .select({ publicId: s.users.id, name: s.users.name, email: s.users.email })
    .from(s.users)
    .where(and(
      inArray(s.users.role, STAFF_ROLES),
      eq(s.users.isSystem, false),
      eq(s.users.status, "active"),
      memberVisible(sql`${s.users.id}`, visible),
    ))
    .orderBy(s.users.name);
}

export async function listStaffCodes(
  db: Db,
  visible: Visible,
  opts: {
    now: number;
    dates: { from?: string; to?: string };
    type?: StaffCodeKind;
    issuer?: string;
    q?: string;
    status?: string;
    sort: SortState<StaffCodeSortColumn>;
    size: number;
    offset: number;
    /** Without customer:read the customer is neither returned nor searched. */
    canCustomer: boolean;
  },
) {
  if (noVisibleOrgs(visible)) {
    return { rows: [], agg: { issued: 0, used: 0, open: 0, given: "0" }, total: 0 };
  }
  const { now, sort } = opts;

  // Every redemption counts toward used/unused, but money, customer and order come only from this staff member's clients.
  const mine = (value: AnyColumn) => (visible === "all" ? sql`${value}` : sql`case when ${orgScope(s.orders.organizationId, visible)} then ${value} end`);
  const uses = db
    .select({
      couponId: s.couponRedemptions.couponId,
      count: sql<number>`cast(count(*) as integer)`.as("use_count"),
      applied: sql<number | null>`sum(${mine(s.couponRedemptions.amountApplied)})`.as("applied"),
      firstUserId: sql<string | null>`min(${mine(s.couponRedemptions.userId)})`.as("first_user_id"),
      firstOrderId: sql<string | null>`min(${mine(s.couponRedemptions.orderId)})`.as("first_order_id"),
    })
    .from(s.couponRedemptions)
    .leftJoin(s.orders, eq(s.orders.id, s.couponRedemptions.orderId))
    .groupBy(s.couponRedemptions.couponId)
    .as("uses");

  const used = sql`coalesce(${uses.count}, 0)`;
  const budget = sql`coalesce(${s.coupons.maxRedemptions}, 1)`;
  const left = sql`${used} < ${budget}`;
  const statusWhere: Record<string, SQL | undefined> = {
    used: sql`${used} >= ${budget}`,
    unused: and(left, couponLiveSql(now)),
    expired: and(left, couponExpiredSql(now)),
    revoked: and(left, eq(s.coupons.active, false)),
  };

  const q = opts.q?.trim();
  const pattern = q ? `%${q}%` : undefined;
  const base = and(
    couponScope(visible),
    opts.type ? eq(s.coupons.kind, opts.type) : inArray(s.coupons.kind, ["rep_code", "rep_daily"]),
    epochBoundsWhere(s.coupons.createdAt, opts.dates),
    opts.issuer ? eq(s.users.id, opts.issuer) : undefined,
    pattern
      ? or(
          sql`lower(${s.coupons.code}) like lower(${pattern})`,
          sql`lower(${s.users.name}) like lower(${pattern})`,
          sql`lower(${s.users.email}) like lower(${pattern})`,
          exists(
            db
              .select({ one: sql`1` })
              .from(s.couponRedemptions)
              .innerJoin(searchUser, eq(searchUser.id, s.couponRedemptions.userId))
              .innerJoin(searchOrder, eq(searchOrder.id, s.couponRedemptions.orderId))
              .where(and(
                eq(s.couponRedemptions.couponId, s.coupons.id),
                orgScope(searchOrder.organizationId, visible),
                or(
                  opts.canCustomer ? sql`lower(${searchUser.name}) like lower(${pattern})` : undefined,
                  opts.canCustomer ? sql`lower(${searchUser.email}) like lower(${pattern})` : undefined,
                  sql`lower(${searchOrder.id}) like lower(${pattern})`,
                ),
              )),
          ),
        )
      : undefined,
  );
  const where = and(base, opts.status ? statusWhere[opts.status] : undefined);

  const [rawRows, [aggRow], [{ total }]] = await Promise.all([
    db
      .select({
        publicId: s.coupons.id,
        kind: s.coupons.kind,
        active: s.coupons.active,
        code: s.coupons.code,
        amount: s.coupons.valueAmount,
        capPct: s.coupons.capPct,
        capAmount: s.coupons.capAmount,
        maxUses: s.coupons.maxRedemptions,
        note: s.coupons.description,
        createdAt: s.coupons.createdAt,
        expiresAt: s.coupons.expiresAt,
        issuerName: s.users.name,
        issuerEmail: s.users.email,
        uses: uses.count,
        applied: uses.applied,
        customerName: opts.canCustomer ? customer.name : sql<null>`null`,
        customerEmail: opts.canCustomer ? customer.email : sql<null>`null`,
        orderPublicId: s.orders.id,
      })
      .from(s.coupons)
      .innerJoin(s.users, eq(s.users.id, s.coupons.ownerUserId))
      .leftJoin(uses, eq(uses.couponId, s.coupons.id))
      .leftJoin(customer, eq(customer.id, uses.firstUserId))
      .leftJoin(s.orders, eq(s.orders.id, uses.firstOrderId))
      .where(where)
      .orderBy(...pageOrder(sort.dir, SORT_COL[sort.column], s.coupons.id))
      .limit(opts.size)
      .offset(opts.offset),
    db
      .select({
        issued: sql<number>`cast(count(*) as integer)`,
        used: sql<number>`cast(coalesce(sum(case when ${statusWhere.used} then 1 else 0 end), 0) as integer)`,
        open: sql<number>`cast(coalesce(sum(case when ${statusWhere.unused} then 1 else 0 end), 0) as integer)`,
        given: sql<number>`coalesce(sum(${uses.applied}), 0)`,
      })
      .from(s.coupons)
      .innerJoin(s.users, eq(s.users.id, s.coupons.ownerUserId))
      .leftJoin(uses, eq(uses.couponId, s.coupons.id))
      .where(base),
    db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(s.coupons)
      .innerJoin(s.users, eq(s.users.id, s.coupons.ownerUserId))
      .leftJoin(uses, eq(uses.couponId, s.coupons.id))
      .where(where),
  ]);

  const rows = rawRows.map((r) => ({
    ...r,
    applied: r.applied == null ? null : (Number(r.applied) / 100).toFixed(2),
  }));
  const givenCents = Number(aggRow!.given ?? 0);
  const agg = {
    issued: aggRow!.issued,
    used: aggRow!.used,
    open: aggRow!.open,
    given: givenCents === 0 ? "0" : (givenCents / 100).toFixed(2),
  };
  return { rows, agg, total };
}

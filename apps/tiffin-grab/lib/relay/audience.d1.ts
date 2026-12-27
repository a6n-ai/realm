import { and, asc, eq, gt, isNotNull, max, ne, sql, type SQL } from "drizzle-orm";
import type { AudienceDef } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { toCents } from "@/lib/money";
import { RUNNING } from "@/lib/orders/status";
import { PAID } from "@/lib/payments/status";
import { parseAudienceValue, type Selection } from "./audience-value";
import { EMPTY_AUDIENCE_PAGE, HOOK_LIMIT, recipient, type AudiencePage, type HookRecipient } from "./audience.pure";

export type { AudiencePage, HookRecipient };

// D1 stores customer groups (`coin_grant_groups` / `coin_grant_group_members`), orders, payments, and users,
// while external contact lists (`contact_list` / `contact_list_member`) live in Relay and have no D1 tables.
// Segment/list counts and pages reflect D1 customer records only; external `lists` selections yield empty locally.

type SegmentDef = NonNullable<AudienceDef["segment"]>;

async function activeCustomersD1(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ userId: s.users.id })
    .from(s.users)
    .innerJoin(s.orders, eq(s.orders.userId, s.users.id))
    .where(
      and(
        sql`${s.orders.status} in (select value from json_each(${JSON.stringify([...RUNNING])}))`,
        eq(s.users.status, "active"),
      ),
    );
  return rows.map((r) => r.userId);
}

async function resolveSegmentD1(db: Db, segment: SegmentDef): Promise<string[]> {
  const having: SQL[] = [];
  if (segment.minOrderCount) having.push(sql`count(*) >= ${segment.minOrderCount}`);
  if (segment.minTotalSpend) having.push(sql`coalesce(sum(${s.orders.total}), 0) >= ${toCents(segment.minTotalSpend)}`);
  if (segment.lastOrderAfter) having.push(sql`max(${s.orders.createdAt}) >= ${segment.lastOrderAfter}`);
  if (segment.lastOrderBefore) having.push(sql`max(${s.orders.createdAt}) <= ${segment.lastOrderBefore}`);

  const filters: SQL[] = [isNotNull(s.orders.userId)];
  if (segment.requireVerifiedPhone) filters.push(eq(s.users.phoneVerified, true));

  const rows = await db
    .select({ userId: s.orders.userId })
    .from(s.orders)
    .innerJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(and(...filters))
    .groupBy(s.orders.userId)
    .having(having.length ? and(...having) : sql`1 = 1`);

  return rows.map((r) => r.userId!).filter(Boolean);
}

async function audienceIds(db: Db, audience: string): Promise<string[] | null> {
  if (audience === "active_customers") return activeCustomersD1(db);
  if (audience.startsWith("group:")) {
    const publicId = audience.slice("group:".length);
    const rows = await db
      .select({ userId: s.customerGroupMembers.userId })
      .from(s.customerGroupMembers)
      .innerJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupMembers.groupId))
      .where(eq(s.customerGroups.id, publicId));
    return rows.map((r) => r.userId);
  }
  if (audience.startsWith("segment:")) {
    try {
      return await resolveSegmentD1(db, JSON.parse(audience.slice("segment:".length)) as SegmentDef);
    } catch {
      return null;
    }
  }
  return null;
}

async function selectedIds(db: Db, { active, groups, segment }: Selection): Promise<string[]> {
  const found = await Promise.all([
    active ? activeCustomersD1(db) : Promise.resolve([] as string[]),
    groups.length
      ? db
          .select({ userId: s.customerGroupMembers.userId })
          .from(s.customerGroupMembers)
          .innerJoin(s.customerGroups, eq(s.customerGroups.id, s.customerGroupMembers.groupId))
          .where(sql`${s.customerGroups.id} in (select value from json_each(${JSON.stringify(groups)}))`)
          .then((rows) => rows.map((r) => r.userId))
      : Promise.resolve([] as string[]),
    Object.keys(segment).length ? resolveSegmentD1(db, segment) : Promise.resolve([] as string[]),
  ]);
  return [...new Set(found.flat())];
}

function mixedCustomersSql(ids: string[], after: string): SQL | null {
  if (!ids.length) return null;
  const paidJson = JSON.stringify([...PAID]);
  const idsJson = JSON.stringify(ids);
  return sql`
    select lower(trim(${s.users.email})) as email,
           ${s.users.name} as name,
           max(${s.orders.createdAt}) as at
    from ${s.users}
    inner join ${s.orders} on ${s.orders.userId} = ${s.users.id}
    inner join ${s.payments} on ${s.payments.orderId} = ${s.orders.id}
    where ${s.users.id} in (select value from json_each(${idsJson}))
      and ${s.users.status} = 'active'
      and ${s.users.notifyEmail} = 1
      and ${s.users.email} is not null
      and trim(${s.users.email}) <> ''
      and ${s.payments.status} in (select value from json_each(${paidJson}))
      and lower(trim(${s.users.email})) > ${after}
    group by lower(trim(${s.users.email}))
  `;
}

type MixedRow = { email: string; name: string | null; at: number };

async function mixedPage(db: Db, selection: Selection, after: string, size: number): Promise<AudiencePage> {
  const ids = await selectedIds(db, selection);
  const query = mixedCustomersSql(ids, after);
  if (!query) return EMPTY_AUDIENCE_PAGE;
  const rows = await db.all<MixedRow>(sql`${query} order by email asc limit ${size + 1}`);
  const page = rows.slice(0, size);
  return {
    recipients: page.map((r) => recipient(r.email, r.name, "implied", Number(r.at))),
    nextCursor: rows.length > size ? page[page.length - 1]!.email : null,
  };
}

/** How many D1 customer addresses a `mix:` audience holds now (external Relay contact lists are not stored in D1). */
export async function countAudience(db: Db, audience: string | null): Promise<number> {
  const ids = await selectedIds(db, parseAudienceValue(audience));
  const query = mixedCustomersSql(ids, "");
  if (!query) return 0;
  const rows = await db.all<{ n: number }>(sql`select cast(count(*) as integer) as n from (${query})`);
  return Number(rows[0]?.n ?? 0);
}

/** One page of the D1 audience Relay pulls for a campaign, using text user id or email cursor pagination. */
export async function resolveAudiencePage(
  db: Db,
  audience: string | null,
  cursor: string | null,
  limit: number,
): Promise<AudiencePage> {
  if (!audience) return EMPTY_AUDIENCE_PAGE;
  const size = Math.min(Math.max(1, Math.floor(limit)), HOOK_LIMIT);
  if (audience.startsWith("mix:")) return mixedPage(db, parseAudienceValue(audience), cursor ?? "", size);

  const ids = await audienceIds(db, audience);
  return ids ? recipientsPage(db, ids, cursor, size) : EMPTY_AUDIENCE_PAGE;
}

/** Those of `ids` who may get marketing mail and have paid for an order, dated by their latest paid order. */
export async function recipientsOf(db: Db, ids: string[]): Promise<HookRecipient[]> {
  const all: HookRecipient[] = [];
  let cursor: string | null = null;
  do {
    const page: AudiencePage = await recipientsPage(db, ids, cursor, HOOK_LIMIT);
    all.push(...page.recipients);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

async function recipientsPage(db: Db, ids: string[], cursor: string | null, size: number): Promise<AudiencePage> {
  if (ids.length === 0) return EMPTY_AUDIENCE_PAGE;
  const rows = await db
    .select({ id: s.users.id, name: s.users.name, email: s.users.email })
    .from(s.users)
    .where(
      and(
        sql`${s.users.id} in (select value from json_each(${JSON.stringify(ids)}))`,
        cursor != null && cursor !== "" ? gt(s.users.id, cursor) : undefined,
        eq(s.users.status, "active"),
        eq(s.users.notifyEmail, true),
        isNotNull(s.users.email),
        ne(s.users.email, ""),
      ),
    )
    .orderBy(asc(s.users.id))
    .limit(size + 1);

  const hasMore = rows.length > size;
  const page = rows.slice(0, size);
  if (page.length === 0) return EMPTY_AUDIENCE_PAGE;

  const pageIdsJson = JSON.stringify(page.map((r) => r.id));
  const paidJson = JSON.stringify([...PAID]);
  const paid = await db
    .select({ userId: s.orders.userId, at: max(s.orders.createdAt) })
    .from(s.orders)
    .innerJoin(s.payments, eq(s.payments.orderId, s.orders.id))
    .where(
      and(
        sql`${s.orders.userId} in (select value from json_each(${pageIdsJson}))`,
        sql`${s.payments.status} in (select value from json_each(${paidJson}))`,
      ),
    )
    .groupBy(s.orders.userId);
  const paidAt = new Map(paid.map((r) => [String(r.userId), Number(r.at)]));

  const recipients = page.flatMap((u): HookRecipient[] => {
    const consentAt = paidAt.get(u.id);
    return consentAt === undefined ? [] : [recipient(u.email, u.name, "implied", consentAt)];
  });
  return { recipients, nextCursor: hasMore ? page[page.length - 1]!.id : null };
}

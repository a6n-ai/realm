import { and, asc, eq, gt, inArray, isNotNull, ne, max, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { contactList, contactListMember, customerGroupMembers, customerGroups, orders, payments, users } from "@/db/schema";
import { resolveSegment } from "@/lib/campaigns/segment";
import { activeCustomers } from "@/lib/notifications/active-customers";
import { PAID } from "@/lib/payments/status";
import { parseAudienceValue, type Selection } from "./audience-value";

// Mirrors relay-v2 core/audience-hook.ts (HookRecipient, AudiencePage); copied, not imported.
export type HookRecipient = {
  email: string;
  firstName?: string;
  lastName?: string;
  consent: "express" | "implied";
  consentAt: number;
};
export type AudiencePage = { recipients: HookRecipient[]; nextCursor: string | null };

const HOOK_LIMIT = 500;
const EMPTY: AudiencePage = { recipients: [], nextCursor: null };

async function audienceIds(audience: string): Promise<bigint[] | null> {
  if (audience === "active_customers") return (await activeCustomers()).map((r) => r.userId);
  if (audience.startsWith("group:")) {
    const publicId = audience.slice("group:".length);
    return db
      .select({ userId: customerGroupMembers.userId })
      .from(customerGroupMembers)
      .innerJoin(customerGroups, eq(customerGroups.id, customerGroupMembers.groupId))
      .where(eq(customerGroups.publicId, publicId))
      .then((rows) => rows.map((r) => r.userId));
  }
  if (audience.startsWith("segment:")) {
    try {
      return await resolveSegment(JSON.parse(audience.slice("segment:".length)));
    } catch {
      return null;
    }
  }
  return null;
}

/** Every user id the customer sources of a selection name. */
async function selectedIds({ active, groups, segment }: Selection): Promise<bigint[]> {
  const found = await Promise.all([
    active ? activeCustomers().then((rows) => rows.map((r) => r.userId)) : [],
    groups.length
      ? db
          .select({ userId: customerGroupMembers.userId })
          .from(customerGroupMembers)
          .innerJoin(customerGroups, eq(customerGroups.id, customerGroupMembers.groupId))
          .where(inArray(customerGroups.publicId, groups))
          .then((rows) => rows.map((r) => r.userId))
      : [],
    // An empty segment would match every customer.
    Object.keys(segment).length ? resolveSegment(segment) : [],
  ]);
  return [...new Set(found.flat())];
}

/**
 * One row per address across the chosen lists and customers, or null when the selection names nothing.
 * A list's consent belongs to the list; a customer's is implied by the latest paid order. Express wins over implied.
 * `unsubscribed_at` on any list and a customer's "no email" switch exclude the address whichever source named it.
 */
async function mixedRows(selection: Selection, after: string): Promise<SQL | null> {
  const ids = await selectedIds(selection);
  const sources: SQL[] = [];
  if (selection.lists.length) {
    sources.push(sql`
      select lower(btrim(${contactListMember.email})) as email, ${contactListMember.name} as name,
             ${contactList.consentSource} in ('express_optin', 'event_signup') as express, ${contactList.consentAt} as at
      from ${contactListMember} inner join ${contactList} on ${contactList.id} = ${contactListMember.listId}
      where ${inArray(contactList.publicId, selection.lists)}`);
  }
  if (ids.length) {
    sources.push(sql`
      select lower(btrim(${users.email})) as email, ${users.name} as name, false as express, paid.at
      from ${users}
      inner join (
        select ${orders.userId} as user_id, max(${orders.createdAt}) as at
        from ${orders} inner join ${payments} on ${payments.orderId} = ${orders.id}
        where ${inArray(payments.status, [...PAID])}
        group by ${orders.userId}
      ) paid on paid.user_id = ${users.id}
      where ${inArray(users.id, ids)} and ${users.status} = 'active'`);
  }
  if (!sources.length) return null;
  return sql`
    select picked.email,
           (array_agg(picked.name order by picked.express desc) filter (where btrim(picked.name) <> ''))[1] as name,
           bool_or(picked.express) as express,
           coalesce(max(picked.at) filter (where picked.express), max(picked.at)) as at
    from (${sql.join(sources, sql` union all `)}) picked
    where picked.email <> '' and picked.email > ${after}
      and picked.email not in (
        select lower(btrim(email)) from users where notify_email = false and email is not null
        union all
        select lower(btrim(email)) from contact_list_member where unsubscribed_at is not null and email is not null
      )
    group by picked.email`;
}

type MixedRow = { email: string; name: string | null; express: boolean; at: string | number };

function recipient(email: string, fullName: string | null, consent: HookRecipient["consent"], consentAt: number): HookRecipient {
  const name = fullName?.trim();
  const space = name?.indexOf(" ") ?? -1;
  return {
    email,
    ...(name ? { firstName: space < 0 ? name : name.slice(0, space), ...(space < 0 ? {} : { lastName: name.slice(space + 1).trim() }) } : {}),
    consent,
    consentAt,
  };
}

/** A `mix:` audience pages by email: it has sources that are not customers, so there is no user id to page by. */
async function mixedPage(selection: Selection, after: string, size: number): Promise<AudiencePage> {
  const query = await mixedRows(selection, after);
  if (!query) return EMPTY;
  const rows = (await db.execute(sql`${query} order by picked.email limit ${size + 1}`)) as unknown as MixedRow[];
  const page = rows.slice(0, size);
  return {
    recipients: page.map((r) => recipient(r.email, r.name, r.express ? "express" : "implied", Number(r.at))),
    nextCursor: rows.length > size ? page[page.length - 1]!.email : null,
  };
}

/** How many addresses a `mix:` audience holds now. Relay removes its own opt-outs from these when it sends. */
export async function countAudience(audience: string | null): Promise<number> {
  const query = await mixedRows(parseAudienceValue(audience), "");
  if (!query) return 0;
  const rows = (await db.execute(sql`select count(*)::int as n from (${query}) every_address`)) as unknown as { n: number }[];
  return rows[0]?.n ?? 0;
}

/**
 * One page of the audience Relay pulls for a campaign. Relay never rechecks notifyEmail, so every
 * filter here is the send rule. For the single-source forms, consent is "implied" by a purchase: the latest paid order's created_at (Relay applies the
 * 730-day rule). A customer with no paid order has no implied consent, so is left out.
 */
export async function resolveAudiencePage(audience: string | null, cursor: string | null, limit: number): Promise<AudiencePage> {
  if (!audience) return EMPTY;
  const size = Math.min(Math.max(1, Math.floor(limit)), HOOK_LIMIT);
  if (audience.startsWith("mix:")) return mixedPage(parseAudienceValue(audience), cursor ?? "", size);
  let after = 0n;
  if (cursor !== null) {
    try {
      after = BigInt(cursor);
    } catch {
      return EMPTY;
    }
  }
  const ids = await audienceIds(audience);
  if (!ids || ids.length === 0) return EMPTY;

  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(
      and(
        inArray(users.id, ids),
        gt(users.id, after),
        eq(users.status, "active"),
        eq(users.notifyEmail, true),
        isNotNull(users.email),
        ne(users.email, ""),
      ),
    )
    .orderBy(asc(users.id))
    .limit(size + 1);

  const hasMore = rows.length > size;
  const page = rows.slice(0, size);
  if (page.length === 0) return EMPTY;

  const paid = await db
    .select({ userId: orders.userId, at: max(orders.createdAt) })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(and(inArray(orders.userId, page.map((r) => r.id)), inArray(payments.status, [...PAID])))
    .groupBy(orders.userId);
  const paidAt = new Map(paid.map((r) => [String(r.userId), Number(r.at)]));

  const recipients = page.flatMap((u): HookRecipient[] => {
    const consentAt = paidAt.get(String(u.id));
    return consentAt === undefined ? [] : [recipient(u.email!, u.name, "implied", consentAt)];
  });
  return { recipients, nextCursor: hasMore ? String(page[page.length - 1]!.id) : null };
}

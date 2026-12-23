import { NotFoundError, ValidationError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Country as CountryCode } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CustomerSortColumn } from "@/lib/customers/customer-list-keys";
import { appTodayIso } from "@/lib/dates/today";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { chunks } from "@/lib/menu/batch.d1";
import { fromCents } from "@/lib/money";
import { MENU_REMINDER_KEY } from "@/lib/notifications/menu-reminder.d1";
import type { SendState } from "@/lib/notifications/send-state";
import { inOrderStatuses, RUNNING } from "@/lib/orders/status";
import { totalSpent as ledgerTotalSpent } from "@/lib/payments/ledger.service.d1";
import { inStatuses, PAID, PENDING, UNPAID } from "@/lib/payments/status";
import type { DeliveryState } from "@/lib/relay/delivery-state.pure";
import { isCustomerRole } from "@/lib/roles";
import { parseCustomerContact, requireEmail } from "@/lib/services/contact";
import { customerReachable, customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { walletEntryLabel } from "@/lib/wallet/source-labels";
import { STAFF_ACCOUNT_MESSAGE } from "./customer-messages";
import { addressEventLabel, inquiryTimeline } from "./customers.pure";

export { addressEventLabel, inquiryTimeline, STAFF_ACCOUNT_MESSAGE };
export type { CustomerSortColumn };

/**
 * Customer accounts a phone and an email point at. One id is the customer; two means the number is one customer's and the address
 * another's. createOrder and the staff order form both use this, so the form shows the account the order would land on.
 */
export async function matchCustomerAccounts(db: Db, phone: string, email: string): Promise<string[]> {
  const rows = await db.select({ id: s.users.id }).from(s.users).where(and(or(eq(s.users.phone, phone), eq(s.users.email, email)), eq(s.users.role, "user"))).limit(2);
  return rows.map((r) => r.id);
}

/**
 * Find-or-provision a customer (role "user") by phone; returns users.id. Two checkouts for one phone race on the unique phone index: the
 * loser's insert does nothing and it reads the winner's row. No credential row: the customer has no password until they choose one.
 */
export async function provisionCustomerByPhone(
  db: Db,
  contact: { fullName: string; phone: string; email: string; addressLine?: string; city?: string; postalCode?: string },
  createdBy: string | null,
): Promise<string> {
  const email = requireEmail(contact.email);
  const [existing] = await db.select({ id: s.users.id, role: s.users.role }).from(s.users).where(eq(s.users.phone, contact.phone)).limit(1);
  if (existing) {
    if (!isCustomerRole(existing.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    return existing.id;
  }
  const [clash] = await db.select({ id: s.users.id, role: s.users.role }).from(s.users).where(eq(s.users.email, email)).limit(1);
  if (clash) {
    if (!isCustomerRole(clash.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    throw new ValidationError("That email is already in use");
  }
  const inserted = await db.insert(s.users)
    .values({ phone: contact.phone, email, name: contact.fullName, role: "user", createdBy, addressLine: contact.addressLine, city: contact.city, postalCode: contact.postalCode } as never)
    // No target: SQLite cannot name a partial unique index here, and any clash (phone or email) must read as "someone else got there first".
    .onConflictDoNothing()
    .returning({ id: s.users.id });
  if (inserted[0]?.id) return inserted[0].id;
  const [raced] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.phone, contact.phone)).limit(1);
  if (!raced) throw new ValidationError("That email is already in use");
  return raced.id;
}

/**
 * Subscribe's email step: the customer exists before checkout so the email OTP (which never creates users) can sign them in. Unverified
 * and without a credential until that OTP proves the email. False when the email already has an account.
 */
export async function provisionCustomerByEmail(db: Db, contact: { fullName: string; email: string }): Promise<boolean> {
  const inserted = await db.insert(s.users).values({ email: contact.email, name: contact.fullName, role: "user" } as never).onConflictDoNothing({ target: s.users.email }).returning({ id: s.users.id });
  return inserted.length > 0;
}

// ---- the rest of customers.service.ts (identity, invites, lookups) ----
// Not ported: the list page, the dashboard and the wallet/address/payment timelines (read-only Postgres SQL over joined aggregates: lib/analytics
// and the customer detail loaders need their own D1 queries), and the PG entity plumbing around them.

export const CUSTOMER_INVITATION_EVENT = "customer_invitation";

/** What the PG service called out to: Better Auth mail, the invite link, Relay suppressions and the app origin. */
export type CustomerDeps = {
  phoneCountry(): Promise<CountryCode>;
  sendVerificationEmail(email: string, callbackURL: string): Promise<void>;
  sendInviteLink(email: string): Promise<void>;
  inviteUrl(email: string): Promise<string>;
  origin(): string;
  /** Addresses Relay will not mail (all-stream suppressions). */
  suppressed?(emails: string[]): Promise<Set<string>>;
};

/**
 * A customer the actor may touch: tied to a visible organization (an order or a membership), or tied to none at all (a customer just
 * created with no order yet). One tied to an organization they cannot see is never named, searched or mailed.
 */
const reachable = (visible: Visible) =>
  sql`(${customerVisible(sql`u.id`, visible)} or (not exists (select 1 from orders uo where uo.user_id = u.id) and not exists (select 1 from member um where um.user_id = u.id)))`;

/**
 * Customer-only creation (no order). Idempotent by phone for a customer the actor can reach. A phone held by someone tied to another client is
 * refused without a hint who: returning their id would hand out an account the actor may not open. `createdBy` is the signed-in staff member.
 */
export async function createCustomer(db: Db, deps: CustomerDeps, createdBy: string | null, visible: Visible, contact: { fullName: string; phone: string; email: string }): Promise<{ publicId: string }> {
  const { phone, email } = parseCustomerContact(contact, await deps.phoneCountry());
  const [held] = await db.all<{ ok: number }>(sql`select ${reachable(visible)} as ok from users u where u.phone = ${phone} limit 1`);
  if (held && !held.ok) throw new ValidationError("That phone is already in use");
  return { publicId: await provisionCustomerByPhone(db, { fullName: contact.fullName, phone, email }, createdBy) };
}

async function customerRow(db: Db, visible: Visible, email: string) {
  if (noVisibleOrgs(visible)) throw new NotFoundError("Customer not found");
  const [u] = await db.all<{ role: string; password: string | null }>(sql`select u.role as role, (select a.password from account a where a.user_id = u.id and a.provider_id = 'credential') as password from users u where u.email = ${email.toLowerCase()} and ${reachable(visible)} limit 1`);
  if (!u) throw new NotFoundError("Customer not found");
  return u;
}

/** Mail the "set your password" verification link. Throws, so a resend button surfaces the failure. */
export async function sendAccountSetupEmail(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<void> {
  const u = await customerRow(db, visible, email);
  if (u.password) throw new ValidationError("This customer already has a password set");
  await deps.sendVerificationEmail(email, `${deps.origin()}/set-password`);
}

/** Customer accounts only: the customers page must never mint a sign-in link for a staff account. */
async function assertCustomerEmail(db: Db, visible: Visible, email: string): Promise<void> {
  const u = await customerRow(db, visible, email);
  if (!isCustomerRole(u.role)) throw new ValidationError("This email belongs to a staff account");
}

export async function sendCustomerInvite(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<void> {
  await assertCustomerEmail(db, visible, email);
  await deps.sendInviteLink(email);
}

export async function customerInviteUrl(db: Db, deps: CustomerDeps, visible: Visible, email: string): Promise<string> {
  await assertCustomerEmail(db, visible, email);
  return deps.inviteUrl(email);
}

/**
 * "Pending" = an active customer account that has never used its email and has no invite queued or sent (a failed send counts as not
 * sent). Pressing "Invite all pending" twice never mails anyone twice. Relay's suppressions drop out through `deps.suppressed`.
 */
async function pendingEmails(db: Db, deps: CustomerDeps, visible: Visible): Promise<string[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.all<{ email: string }>(sql`select u.email as email from users u
    where u.role = 'user' and u.status = 'active' and u.email_verified = 0 and u.email is not null and ${reachable(visible)}
      and not exists (select 1 from relay_outbox r where r.event = ${CUSTOMER_INVITATION_EVENT} and r.recipient_email = u.email and r.status <> 'failed')`);
  const emails = rows.map((r) => r.email);
  if (!deps.suppressed || !emails.length) return emails;
  const blocked = new Set<string>();
  for (const part of chunks(emails, 500)) for (const e of await deps.suppressed(part)) blocked.add(e);
  return emails.filter((e) => !blocked.has(e.trim().toLowerCase()));
}

export async function countPendingInvites(db: Db, deps: CustomerDeps, visible: Visible): Promise<number> {
  return (await pendingEmails(db, deps, visible)).length;
}

/** One-off bulk invite, sequential on purpose (SES shares ~14/s across apps). A failure is counted and skipped, never stops the rest. */
export async function invitePendingCustomers(db: Db, deps: CustomerDeps, visible: Visible): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const email of await pendingEmails(db, deps, visible)) {
    try {
      await deps.sendInviteLink(email);
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

/** Raw equality against the stored canonical values (E.164 phone, lowercased email). A customer tied to a hidden client is not found. */
export async function findExistingByContact(db: Db, visible: Visible, phone: string | null, email?: string | null) {
  const conds = [phone ? sql`u.phone = ${phone}` : null, email ? sql`u.email = ${email.toLowerCase()}` : null].filter((c): c is ReturnType<typeof sql> => c != null);
  if (!conds.length || noVisibleOrgs(visible)) return null;
  const [row] = await db.all<{ id: string; name: string | null }>(sql`select u.id as id, u.name as name from users u where u.role = 'user' and (${sql.join(conds, sql` or `)}) and ${reachable(visible)} limit 1`);
  return row ? { publicId: row.id, fullName: row.name ?? "Customer" } : null;
}

/** Staff typeahead by name, phone or email fragment; never returns a customer tied to an organization the actor cannot see. Empty under 2 characters. */
export async function searchCustomers(db: Db, visible: Visible, query: string) {
  const q = query.trim();
  if (q.length < 2 || noVisibleOrgs(visible)) return [];
  const words = q.split(/\s+/).map((w) => `%${w.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const each = words.map((w) => sql`(lower(u.name) like ${w} escape '\\' or lower(u.phone) like ${w} escape '\\' or lower(u.email) like ${w} escape '\\')`);
  return db.all<{ publicId: string; fullName: string | null; phone: string | null; email: string | null }>(
    sql`select u.id as publicId, u.name as fullName, u.phone as phone, u.email as email from users u where u.role = 'user' and ${sql.join(each, sql` and `)} and ${reachable(visible)} order by u.name limit 8`,
  );
}

// ---- customer list, customer dashboard, and staff 360 customer reads ----

const reachableUsers = (visible: Visible) => customerReachable(sql`${s.users.id}`, visible);

const orderOrgSql = (aliasName: string, visible: Visible): SQL =>
  visible === "all"
    ? sql`1 = 1`
    : sql`${sql.raw(aliasName)}.organization_id in (select value from json_each(${JSON.stringify(visible)}))`;

export type CustomerRow = {
  publicId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  latestStatus: string | null;
  latestOrderAt: number | null;
  orderCount: number;
  totalPaid: string | null;
  freeTiffins: number;
  cancelledOrders: number;
  lastDelivered: string | null;
  joined: boolean;
  lastInvite: SendState | null;
  lastReminder: SendState | null;
};

type RelaySendRow = (SendState & { key?: string }) | null;

const parseJsonRow = <T>(v: unknown): T | null =>
  v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T);

function overlayRelayState(last: RelaySendRow, state: Map<string, DeliveryState> | null): SendState | null {
  if (!last) return null;
  const { key, ...base } = last;
  const hit = key && state ? state.get(key) : undefined;
  const status = (hit ? hit.status : base.status) === "skipped" ? "sent" : (hit ? hit.status : base.status);
  if (!hit) return { ...base, status };
  return { status, at: base.at, deliveredAt: hit.deliveredAt, openedAt: hit.opens > 0 ? hit.sentAt : null };
}

export async function listCustomersPage(
  db: Db,
  visible: Visible,
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<CustomerSortColumn> = { column: "latestOrder", dir: "desc" },
  customFilters?: {
    planCompletesInDays?: number;
    activePlan?: "yes" | "no";
    customerType?: "none" | "ordered" | "new" | "repeat";
    latestStatus?: string;
    orderedIn?: { from?: number; to?: number };
  },
  opts: {
    withPayments?: boolean;
    todayIso?: string;
    now?: number;
    timezone?: string;
    relayState?: (keys: string[]) => Promise<Map<string, DeliveryState>>;
  } = {},
): Promise<Page<CustomerRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };

  const oScope = orderOrgSql("o", visible);
  const planCompletionSubquery = sql<string>`(
    select max(d.delivery_date)
    from ${s.deliveries} d
    join ${s.orders} o on o.id = d.order_id
    where o.user_id = ${s.users.id} and o.status = 'active' and ${oScope}
  )`;

  let extraWhere: SQL | undefined;
  if (customFilters?.planCompletesInDays !== undefined) {
    const today = opts.todayIso ?? appTodayIso(opts.timezone ?? "America/Toronto", opts.now ?? Date.now());
    const end = addDaysIso(today, customFilters.planCompletesInDays);
    extraWhere = sql`${planCompletionSubquery} between ${today} and ${end}`;
  }

  const runningSql = sql.join(RUNNING.map((v) => sql`${v}`), sql`, `);
  const hasRunning = sql`exists (select 1 from ${s.orders} o where o.user_id = ${s.users.id} and ${oScope} and o.status in (${runningSql}))`;
  const liveOrderCount = sql`(select count(*) from ${s.orders} o where o.user_id = ${s.users.id} and ${oScope} and o.status <> 'cancelled')`;
  const f = customFilters;
  const activePlanWhere = f?.activePlan === "yes" ? hasRunning : f?.activePlan === "no" ? sql`not ${hasRunning}` : undefined;
  const customerTypeWhere =
    f?.customerType === "none"
      ? sql`${liveOrderCount} = 0`
      : f?.customerType === "ordered"
        ? sql`${liveOrderCount} >= 1`
        : f?.customerType === "new"
          ? sql`${liveOrderCount} = 1`
          : f?.customerType === "repeat"
            ? sql`${liveOrderCount} >= 2`
            : undefined;
  const latestStatusWhere = f?.latestStatus
    ? sql`(select o.status from ${s.orders} o where o.user_id = ${s.users.id} and ${oScope} order by o.created_at desc, o.rowid desc limit 1) = ${f.latestStatus}`
    : undefined;

  const oi = f?.orderedIn;
  const orderedInWhere = oi && (oi.from != null || oi.to != null)
    ? sql`exists (select 1 from ${s.orders} o where o.user_id = ${s.users.id} and ${oScope}
        ${oi.from != null ? sql`and o.created_at >= ${oi.from}` : sql``} ${oi.to != null ? sql`and o.created_at <= ${oi.to}` : sql``})`
    : undefined;

  const where = and(
    eq(s.users.role, "user"),
    reachableUsers(visible),
    orderedInWhere,
    activePlanWhere,
    customerTypeWhere,
    latestStatusWhere,
    conditionToSql(
      condition,
      columnResolver(
        { name: s.users.name, phone: s.users.phone, email: s.users.email, createdAt: s.users.createdAt },
        "sqlite",
      ),
    ),
    extraWhere,
  );

  const paidSql = sql.join(PAID.map((v) => sql`${v}`), sql`, `);
  // cross join pins the loop order: left to itself the planner walks every paid payment and every scheduled delivery once per customer.
  // payments.amount is stored in integer cents (scale 2); aggregate in cents and convert once at the edge.
  const totalPaidCents = sql<number>`cast((select coalesce(sum(p.amount), 0) from ${s.orders} o cross join ${s.payments} p on p.order_id = o.id
    where o.user_id = ${s.users.id} and ${oScope} and p.status in (${paidSql})) as integer)`;
  const latestOrderAt = sql<number | null>`max(${s.orders.createdAt})`;
  const lastDelivered = sql<string | null>`(select max(d.delivery_date) from ${s.orders} o cross join ${s.deliveries} d on d.order_id = o.id
    where o.user_id = ${s.users.id} and ${oScope} and d.status = 'scheduled' and d.optimo_completion_status = 'success')`;
  const freeTiffins = sql<number>`cast(coalesce(sum(${s.orders.complimentaryTiffins}), 0) as integer)`;
  const cancelledOrders = sql<number>`cast(coalesce(sum(case when ${s.orders.status} = 'cancelled' then 1 else 0 end), 0) as integer)`;

  const SORT_COL = {
    name: s.users.name,
    email: s.users.email,
    phone: s.users.phone,
    paid: totalPaidCents,
    free: freeTiffins,
    cancelled: cancelledOrders,
    latestOrder: sql`max(${s.orders.createdAt})`,
    lastDelivered,
  } as const;
  const sortKey = !opts.withPayments && sort.column === "paid" ? "latestOrder" : sort.column;
  const col = SORT_COL[sortKey] ?? s.users.name;

  const orderJoinCond = visible === "all"
    ? eq(s.orders.userId, s.users.id)
    : and(eq(s.orders.userId, s.users.id), orgScope(s.orders.organizationId, visible));

  const [pageIds, [counted]] = await Promise.all([
    db
      .select({ id: s.users.id })
      .from(s.users)
      .leftJoin(s.orders, orderJoinCond)
      .where(where)
      .groupBy(s.users.id)
      .orderBy(...pageOrderD1(sort.dir, col, s.users.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(s.users)
      .where(where),
  ]);
  const total = Number(counted?.count ?? 0);
  if (pageIds.length === 0) return { items: [], page: page.page, size: page.size, total };

  const relayLastInvite = sql<string | null>`(select json_object('status', r.status, 'at', r.created_at, 'deliveredAt', null, 'openedAt', null, 'key', r.idempotency_key)
    from ${s.relayOutbox} r where r.event = ${CUSTOMER_INVITATION_EVENT} and r.recipient_email = ${s.users.email} order by r.created_at desc limit 1)`;
  const relayLastReminder = sql<string | null>`(select json_object('status', r.status, 'at', r.created_at, 'deliveredAt', null, 'openedAt', null, 'key', r.idempotency_key)
    from ${s.relayOutbox} r where json_extract(r.payload, '$.event') = ${MENU_REMINDER_KEY} and r.recipient_id = ${s.users.id} order by r.created_at desc limit 1)`;

  const detail = await db
    .select({
      id: s.users.id,
      publicId: s.users.id,
      name: s.users.name,
      email: s.users.email,
      phone: s.users.phone,
      latestStatus: sql<string | null>`(select o.status from ${s.orders} o where o.user_id = ${s.users.id} and ${oScope} order by o.created_at desc, o.rowid desc limit 1)`,
      latestOrderAt,
      orderCount: sql<number>`cast(count(${s.orders.id}) as integer)`,
      totalPaidCents: opts.withPayments ? totalPaidCents : sql<number | null>`null`,
      freeTiffins,
      cancelledOrders,
      lastDelivered,
      joined: s.users.emailVerified,
      lastInvite: relayLastInvite,
      lastReminder: relayLastReminder,
    })
    .from(s.users)
    .leftJoin(s.orders, orderJoinCond)
    .where(sql`${s.users.id} in (select value from json_each(${JSON.stringify(pageIds.map((r) => r.id))}))`)
    .groupBy(s.users.id);

  const parsed = detail.map(({ id, totalPaidCents: paidCents, lastInvite, lastReminder, latestOrderAt: latestAt, ...rest }) => ({
    id,
    row: {
      ...rest,
      latestOrderAt: latestAt == null ? null : Number(latestAt),
      orderCount: Number(rest.orderCount),
      totalPaid: opts.withPayments ? fromCents(Number(paidCents ?? 0)) : null,
      freeTiffins: Number(rest.freeTiffins),
      cancelledOrders: Number(rest.cancelledOrders),
      lastInvite: parseJsonRow<RelaySendRow>(lastInvite),
      lastReminder: parseJsonRow<RelaySendRow>(lastReminder),
    },
  }));

  const keys = parsed.flatMap((d) => [d.row.lastInvite?.key, d.row.lastReminder?.key]).filter((k): k is string => !!k);
  const relay = keys.length && opts.relayState ? await opts.relayState(keys) : null;
  const byId = new Map<string, CustomerRow>(
    parsed.map(({ id, row }) => [
      id,
      { ...row, lastInvite: overlayRelayState(row.lastInvite, relay), lastReminder: overlayRelayState(row.lastReminder, relay) },
    ]),
  );
  return { items: pageIds.flatMap((r) => byId.get(r.id) ?? []), page: page.page, size: page.size, total };
}

export type CustomerDashboardOrder = {
  publicId: string;
  deploymentId: string;
  planName: string;
  mealSizeName: string;
  durationWeeks: number;
  perTiffinPrice: string;
  total: string;
  status: string;
  startDate: string;
  createdAt: number;
};

export type CustomerDashboard = {
  profile: { name: string | null; email: string | null };
  current: CustomerDashboardOrder | null;
  orders: CustomerDashboardOrder[];
  ordersCount: number;
  activeCount: number;
  totalSpent: string;
};

const SUBSCRIPTION_RANK: Record<string, number> = {
  active: 0, paused: 1, waitlisted: 2, pending: 3, cancelled: 4,
};

/** Customer-owned dashboard summary (self-view, scoped by `userId`). */
export async function getCustomerDashboard(db: Db, userId: string): Promise<CustomerDashboard> {
  const [user] = await db
    .select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  if (!user || !isCustomerRole(user.role)) throw new NotFoundError("Customer not found");

  const [orderRows, totalSpent] = await Promise.all([
    db
      .select({
        publicId: s.orders.id,
        deploymentId: s.orders.deploymentId,
        planName: s.plans.name,
        mealSizeName: s.mealSizes.name,
        durationWeeks: s.orders.durationWeeks,
        perTiffinPrice: s.orders.perTiffinPrice,
        total: s.orders.total,
        status: s.orders.status,
        startDate: s.orders.startDate,
        createdAt: s.orders.createdAt,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .where(eq(s.orders.userId, user.id))
      .orderBy(desc(s.orders.createdAt)),
    ledgerTotalSpent(db, user.id, "all"),
  ]);

  const current = orderRows.reduce<CustomerDashboardOrder | null>((best, o) => {
    if (!best) return o;
    const rank = SUBSCRIPTION_RANK[o.status] ?? Number.MAX_SAFE_INTEGER;
    const bestRank = SUBSCRIPTION_RANK[best.status] ?? Number.MAX_SAFE_INTEGER;
    return rank < bestRank ? o : best;
  }, null);

  return {
    profile: { name: user.name, email: user.email },
    current,
    orders: orderRows,
    ordersCount: orderRows.length,
    activeCount: orderRows.filter((o) => inOrderStatuses(RUNNING, o.status)).length,
    totalSpent,
  };
}

/** Staff 360: scheduled one-day re-addresses from `fromIso` onward, scoped to `visible` orders. */
export async function upcomingAddressChanges(db: Db, visible: Visible, userId: string, fromIso: string) {
  if (noVisibleOrgs(visible)) return [];
  return db
    .select({
      deliveryPublicId: s.deliveries.id,
      deliveryDate: s.deliveries.deliveryDate,
      orderPublicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      fullName: s.deliveries.fullName,
      addressLine: s.deliveries.addressLine,
      city: s.deliveries.city,
      postalCode: s.deliveries.postalCode,
      orderLine: s.orders.addressLine,
      orderUnit: s.orders.addressUnit,
      orderCity: s.orders.city,
      orderPostalCode: s.orders.postalCode,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(
      eq(s.orders.userId, userId),
      orgScope(s.orders.organizationId, visible),
      eq(s.deliveries.status, "scheduled"),
      isNotNull(s.deliveries.addressId),
      gte(s.deliveries.deliveryDate, fromIso),
    ))
    .orderBy(asc(s.deliveries.deliveryDate))
    .limit(50);
}

const walletActor = alias(s.users, "wallet_actor");
const STAFF_WALLET_SOURCES = new Set(["manual_broadcast", "adjustment"]);

/** Staff 360: coin credits/debits for the timeline (lapsed holds excluded). Order-tied entries are scoped by `visible`. */
export async function walletTimeline(db: Db, visible: Visible, userId: string, now = Date.now()) {
  if (noVisibleOrgs(visible)) return [];
  const [ok] = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.id, userId), reachableUsers(visible))).limit(1);
  if (!ok) return [];
  const orderFilter = visible === "all"
    ? undefined
    : or(isNull(s.walletLedger.orderId), sql`${s.walletLedger.orderId} in (select id from orders where ${orderOrgSql("orders", visible)})`);
  const rows = await db
    .select({
      publicId: s.walletLedger.id,
      direction: s.walletLedger.direction,
      coins: s.walletLedger.coins,
      sourceType: s.walletLedger.sourceType,
      memo: s.walletLedger.memo,
      at: s.walletLedger.createdAt,
      actor: walletActor.name,
    })
    .from(s.walletLedger)
    .leftJoin(walletActor, eq(walletActor.id, s.walletLedger.createdBy))
    .where(and(
      eq(s.walletLedger.userId, userId),
      sql`(${s.walletLedger.reservedUntil} is null or ${s.walletLedger.reservedUntil} > ${now})`,
      orderFilter,
    ));
  return rows.map((r) => {
    const by = r.actor ?? (STAFF_WALLET_SOURCES.has(r.sourceType) ? "staff (not recorded)" : null);
    const label = [
      `${r.direction === "credit" ? "+" : "−"}${r.coins} coins · ${walletEntryLabel(r.sourceType)}`,
      r.memo ? `"${r.memo}"` : null,
      by ? `by ${by}` : null,
    ].filter(Boolean).join(" · ");
    return { id: `wallet:${r.publicId}`, kind: "wallet" as const, label, at: r.at };
  });
}

/** Staff 360: address-book changes from the audit log, archived addresses included, scoped by `visible`. */
export async function addressTimeline(db: Db, visible: Visible, userId: string) {
  if (noVisibleOrgs(visible)) return [];
  const [ok] = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.id, userId), reachableUsers(visible))).limit(1);
  if (!ok) return [];
  const book = await db
    .select({ publicId: s.customerAddresses.id, label: s.customerAddresses.label })
    .from(s.customerAddresses)
    .where(and(
      eq(s.customerAddresses.userId, userId),
      visible === "all" ? undefined : or(isNull(s.customerAddresses.organizationId), orgScope(s.customerAddresses.organizationId, visible)),
    ));
  if (!book.length) return [];
  const labelOf = new Map(book.map((b) => [b.publicId, b.label]));
  const rows = await db
    .select({
      publicId: s.auditLog.id,
      entityPublicId: s.auditLog.entityPublicId,
      operation: s.auditLog.operation,
      changes: s.auditLog.changes,
      at: s.auditLog.createdAt,
      by: s.auditLog.createdBy,
      actor: s.users.name,
    })
    .from(s.auditLog)
    .leftJoin(s.users, eq(s.users.id, s.auditLog.createdBy))
    .where(and(
      eq(s.auditLog.entity, "customer_addresses"),
      sql`${s.auditLog.entityPublicId} in (select value from json_each(${JSON.stringify(book.map((b) => b.publicId))}))`,
    ));
  return rows.map((r) => ({
    id: `address:${r.publicId}`,
    kind: "address" as const,
    label: addressEventLabel({ operation: r.operation, changes: r.changes, label: labelOf.get(r.entityPublicId) ?? "", actor: r.actor, byCustomer: r.by === userId }),
    at: Number(r.at),
  }));
}

/** Staff 360: plan and one-day address changes on this customer's visible orders. */
export async function planAddressTimeline(
  db: Db,
  visible: Visible,
  userId: string,
  orderRows: { id: string; publicId: string; deploymentId: string }[],
) {
  if (noVisibleOrgs(visible) || !orderRows.length) return [];
  const byId = new Map(orderRows.map((o) => [o.id, o]));
  const rows = await db
    .select({
      publicId: s.orderActivities.id,
      orderId: s.orderActivities.orderId,
      note: s.orderActivities.note,
      at: s.orderActivities.createdAt,
      by: s.orderActivities.createdBy,
      actor: s.users.name,
    })
    .from(s.orderActivities)
    .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
    .leftJoin(s.users, eq(s.users.id, s.orderActivities.createdBy))
    .where(and(
      eq(s.orders.userId, userId),
      orgScope(s.orders.organizationId, visible),
      sql`${s.orderActivities.orderId} in (select value from json_each(${JSON.stringify(orderRows.map((o) => o.id))}))`,
      or(
        eq(s.orderActivities.type, "delivery_address_changed"),
        and(eq(s.orderActivities.type, "note"), like(s.orderActivities.note, "Delivery address changed%")),
      ),
    ));
  return rows.map((r) => {
    const o = byId.get(r.orderId)!;
    const who = r.by == null ? "system" : r.by === userId ? "customer" : r.actor ?? "staff";
    return {
      id: `plan-address:${o.publicId}:${r.publicId}`,
      kind: "address" as const,
      label: `${o.deploymentId}: ${r.note ?? "Delivery address changed"} · by ${who}`,
      at: Number(r.at),
    };
  });
}

/** Staff 360: profile fields for the customer header and profile card, failing closed outside `visible`. */
export async function getCustomerProfile(db: Db, visible: Visible, userId: string) {
  if (noVisibleOrgs(visible)) throw new NotFoundError("Customer not found");
  const [user] = await db
    .select({
      id: s.users.id,
      publicId: s.users.id,
      name: s.users.name,
      email: s.users.email,
      emailVerified: s.users.emailVerified,
      phone: s.users.phone,
      role: s.users.role,
      createdAt: s.users.createdAt,
      addressLine: s.users.addressLine,
      city: s.users.city,
      province: s.users.province,
      postalCode: s.users.postalCode,
      locale: s.users.locale,
    })
    .from(s.users)
    .where(and(eq(s.users.id, userId), reachableUsers(visible)))
    .limit(1);
  if (!user || !isCustomerRole(user.role)) throw new NotFoundError("Customer not found");
  return user;
}

async function paidPerOrder(db: Db, orderIds: string[]) {
  const out = new Map<string, number>();
  if (!orderIds.length) return out;
  const rows = await db
    .select({
      orderId: s.payments.orderId,
      paidCents: sql<number>`cast(coalesce(sum(${s.payments.amount}), 0) as integer)`,
    })
    .from(s.payments)
    .where(and(
      sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(orderIds)}))`,
      inArray(s.payments.status, [...PAID]),
    ))
    .groupBy(s.payments.orderId);
  for (const r of rows) out.set(r.orderId, Number(r.paidCents) / 100);
  return out;
}

async function planPaymentStatuses(db: Db, orderIds: string[]) {
  const statusByOrder = new Map<string, string>();
  if (!orderIds.length) return statusByOrder;
  const rows = await db
    .select({ orderId: s.payments.orderId, status: s.payments.status, addonRequest: s.payments.addonRequest })
    .from(s.payments)
    .where(sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(orderIds)}))`)
    .orderBy(desc(s.payments.createdAt));
  for (const p of rows) {
    if (!p.addonRequest && !statusByOrder.has(p.orderId)) statusByOrder.set(p.orderId, p.status);
  }
  return statusByOrder;
}

/** Staff 360: a customer's visible orders, newest first. `paymentStatus`/`paid`/`due` are null without `withPayments`. */
export async function getCustomerOrders(db: Db, visible: Visible, userId: string, { withPayments }: { withPayments: boolean }) {
  if (noVisibleOrgs(visible)) return [];
  const orderRows = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.id,
      deploymentId: s.orders.deploymentId,
      fullName: s.orders.fullName,
      city: s.orders.city,
      addressLine: s.orders.addressLine,
      addressUnit: s.orders.addressUnit,
      postalCode: s.orders.postalCode,
      deliveryInstructions: s.orders.deliveryInstructions,
      status: s.orders.status,
      startDate: s.orders.startDate,
      total: s.orders.total,
      createdAt: s.orders.createdAt,
      planName: s.plans.name,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .where(and(eq(s.orders.userId, userId), orgScope(s.orders.organizationId, visible)))
    .orderBy(desc(s.orders.createdAt));
  const ids = orderRows.map((o) => o.id);
  const [statusByOrder, paidByOrder] = withPayments
    ? await Promise.all([planPaymentStatuses(db, ids), paidPerOrder(db, ids)])
    : [new Map<string, string>(), new Map<string, number>()];
  return orderRows.map((o) => {
    const paid = withPayments ? (paidByOrder.get(o.id) ?? 0) : null;
    const due = paid == null || o.status === "cancelled" ? null : Math.max(0, Math.round((Number(o.total) - paid) * 100) / 100);
    return { ...o, paymentStatus: statusByOrder.get(o.id) ?? null, paid, due };
  });
}

/** Staff 360: payment totals, last confirmed delivery, and order count scoped to `visible`. */
export async function getCustomerPayments(db: Db, visible: Visible, userId: string) {
  if (noVisibleOrgs(visible)) {
    return {
      orderCount: 0,
      payment: { totalPaid: 0, paidCount: 0, lastPaidAt: null, pendingCount: 0, outstanding: { count: 0, amount: 0 }, refunded: 0, lastMethod: null, lastDeliveredDate: null },
    };
  }
  const orderIds = (await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.userId, userId), orgScope(s.orders.organizationId, visible)))).map((o) => o.id);
  const paymentRows = orderIds.length
    ? await db
        .select({
          orderId: s.payments.orderId,
          status: s.payments.status,
          method: s.payments.method,
          amount: s.payments.amount,
          capturedAt: s.payments.capturedAt,
          createdAt: s.payments.createdAt,
          addonRequest: s.payments.addonRequest,
        })
        .from(s.payments)
        .where(sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(orderIds)}))`)
        .orderBy(desc(s.payments.createdAt))
    : [];
  const lastDeliveredDate = orderIds.length
    ? await db
        .select({ date: sql<string | null>`max(${s.deliveries.deliveryDate})` })
        .from(s.deliveries)
        .where(and(
          sql`${s.deliveries.orderId} in (select value from json_each(${JSON.stringify(orderIds)}))`,
          eq(s.deliveries.status, "scheduled"),
          eq(s.deliveries.optimoCompletionStatus, "success"),
        ))
        .then(([r]) => r?.date ?? null)
    : null;
  const planPayments = paymentRows.filter((p) => !p.addonRequest);
  const sumOf = (rows: typeof paymentRows) => rows.reduce((sum, p) => sum + Number(p.amount), 0);
  const paid = paymentRows.filter((p) => inStatuses(PAID, p.status));
  const unpaid = paymentRows.filter((p) => inStatuses(UNPAID, p.status));
  return {
    orderCount: orderIds.length,
    payment: {
      totalPaid: sumOf(paid),
      paidCount: paid.length,
      lastPaidAt: paid.reduce<number | null>((at, p) => Math.max(at ?? 0, p.capturedAt ?? p.createdAt), null),
      pendingCount: planPayments.filter((p) => inStatuses(PENDING, p.status)).length,
      outstanding: { count: unpaid.length, amount: sumOf(unpaid) },
      refunded: sumOf(paymentRows.filter((p) => p.status === "refunded")),
      lastMethod: paymentRows[0]?.method ?? null,
      lastDeliveredDate,
    },
  };
}

/** Staff 360: lifetime billed total and first order date scoped to `visible`. */
export async function getCustomerSpend(db: Db, visible: Visible, userId: string) {
  if (noVisibleOrgs(visible)) return { lifetimeSpend: 0, firstOrderAt: null };
  const rows = await db
    .select({ total: s.orders.total, createdAt: s.orders.createdAt })
    .from(s.orders)
    .where(and(eq(s.orders.userId, userId), orgScope(s.orders.organizationId, visible)));
  return {
    lifetimeSpend: rows.reduce((sum, o) => sum + Number(o.total), 0),
    firstOrderAt: rows.reduce<number | null>((first, o) => (first == null || o.createdAt < first ? o.createdAt : first), null),
  };
}

/** Staff 360: inquiries linked to this customer by `customer_id`, scoped to `visible`. */
export async function getCustomerInquiries(db: Db, visible: Visible, userId: string) {
  if (noVisibleOrgs(visible)) return [];
  return db
    .select({
      publicId: s.inquiries.id,
      fullName: s.inquiries.fullName,
      phone: s.inquiries.phone,
      stage: s.inquiries.stage,
      source: s.leadSources.label,
      createdAt: s.inquiries.createdAt,
    })
    .from(s.inquiries)
    .innerJoin(s.leadSources, eq(s.inquiries.sourceId, s.leadSources.id))
    .where(and(eq(s.inquiries.customerId, userId), orgScope(s.inquiries.organizationId, visible)))
    .orderBy(desc(s.inquiries.createdAt));
}

export { sees };


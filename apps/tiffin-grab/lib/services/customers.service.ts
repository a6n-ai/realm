import { formatAddressLine } from "@/lib/catalog/address-line";
import type { SendState } from "@/lib/notifications/send-state";
import { CUSTOMER_INVITATION_EVENT, inviteAlreadySent, lastInviteState } from "@/lib/notifications/invite-state";
import { deliveryState, relaySendState, suppressedEmails } from "@/lib/relay/delivery-state";
import { emailViaRelay } from "@/lib/runtime/env";
import { resolveUserId } from "@/lib/identity/user-ids";
import { appPhoneCountry, parseCustomerContact, requireEmail } from "@/lib/services/contact";
import { inOrderStatuses, RUNNING } from "@/lib/orders/status";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { isCustomerRole } from "@/lib/roles";
import { inStatuses, PAID, PENDING, UNPAID } from "@/lib/payments/status";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, like, or, sql } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { conditionToSql, columnResolver, pageOrder } from "@foundry/database";
import { db, type Tx } from "@/db/client";
import { auditLog, customerAddresses, orderActivities, walletLedger } from "@/db/schema";
import { alias } from "drizzle-orm/pg-core";
import { unexpired } from "@foundry/wallet";
import { walletEntryLabel } from "@/lib/wallet/source-labels";
import { account, campaign, deliveries, inquiries, leadSources, mealSizes, messageSuppression, notificationOutbox, orders, payments, plans, relayOutbox, users } from "@/db/schema";
import { MENU_REMINDER_KEY } from "@/lib/notifications/menu-reminder";
import type { SortState } from "@foundry/design-system/list-sort";
import type { CustomerSortColumn } from "@/lib/customers/customer-list-keys";
import { auth } from "@/lib/auth";
import { createCustomerInviteUrl, sendCustomerInviteLink } from "@/lib/auth/invite-links";
import { ledgerService } from "../payments/ledger.service";
import { displayName } from "@/lib/inquiries/display";
import { appOrigin } from "@/lib/runtime/env";


// Shown whenever checkout resolves an existing account whose role isn't
// "user" — a staff/admin account must never become an order's owner, whether
// via a signed-in staff session (checked in create-order.ts) or a guest
// checkout that happens to share their phone/email (checked here).
export const STAFF_ACCOUNT_MESSAGE = "This phone or email belongs to a staff account — please sign in to the Tiffin Grab dashboard instead.";

/**
 * Customer accounts a phone and an email point at. One id is the customer; two means
 * the number is one customer's and the address another's. createOrder and the staff
 * order form both use this, so the form shows the account the order would land on.
 */
export async function matchCustomerAccounts(tx: Tx | typeof db, phone: string, email: string): Promise<bigint[]> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(or(eq(users.phone, phone), eq(users.email, email)), eq(users.role, "user")))
    .limit(2);
  return rows.map((r) => r.id);
}

// Find-or-provision a customer (role "user") by phone. Returns internal users.id.
// Lifted verbatim from createOrder so both paths share one provisioning rule.
export async function provisionCustomerByPhone(
  tx: Tx,
  contact: { fullName: string; phone: string; email: string; addressLine?: string; city?: string; postalCode?: string },
  createdBy: bigint | null,
): Promise<bigint> {
  const email = requireEmail(contact.email);

  const [existing] = await tx.select({ id: users.id, role: users.role }).from(users).where(eq(users.phone, contact.phone)).limit(1);
  if (existing) {
    if (!isCustomerRole(existing.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    return existing.id;
  }

  const [clash] = await tx.select({ id: users.id, role: users.role }).from(users).where(eq(users.email, email)).limit(1);
  if (clash) {
    if (!isCustomerRole(clash.role)) throw new ValidationError(STAFF_ACCOUNT_MESSAGE);
    throw new ValidationError("That email is already in use");
  }
  // No credential row: a provisioned customer has NO password until they choose
  // one (checkout mails them a verify link → /set-password; otherwise the email
  // OTP reset works). Never issue a password on their behalf.
  const inserted = await tx
    .insert(users)
    .values({
      phone: contact.phone,
      email,
      name: contact.fullName,
      role: "user",
      createdBy,
      // Only set on first provisioning (never overwrites an existing customer's
      // own address on conflict) — this is the customer's first known address,
      // straight from the order/checkout that created their account.
      addressLine: contact.addressLine,
      city: contact.city,
      postalCode: contact.postalCode,
    })
    .onConflictDoNothing({ target: users.phone, where: sql`${users.phone} is not null` })
    .returning({ id: users.id });
  if (inserted[0]?.id) return inserted[0].id;
  const [raced] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, contact.phone)).limit(1);
  return raced.id;
}

// Subscribe email step: create the customer before checkout so the email OTP
// (disableSignUp — it never creates users) can sign them in. The row stays
// unverified, with no credential, until that OTP proves the email, so typing
// someone else's address gives nobody a session. Phone is left null — checkout
// collects it per order. Returns false when the email already has an account.
// ponytail: one unverified row per typed email; sweep never-verified rows if junk piles up.
export async function provisionCustomerByEmail(contact: { fullName: string; email: string }): Promise<boolean> {
  const inserted = await db
    .insert(users)
    .values({ email: contact.email, name: contact.fullName, role: "user" })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  return inserted.length > 0;
}

// Customer-only creation (no order). Idempotent by phone.
export async function createCustomer(
  contact: { fullName: string; phone: string; email: string },
  opts: { actorId?: string | null },
): Promise<{ publicId: string }> {
  const { phone, email } = parseCustomerContact(contact, await appPhoneCountry());
  return db.transaction(async (tx) => {
    const createdBy = await resolveUserId(tx, opts.actorId);
    const id = await provisionCustomerByPhone(
      tx,
      { fullName: contact.fullName, phone, email },
      createdBy,
    );
    const [row] = await tx.select({ publicId: users.publicId }).from(users).where(eq(users.id, id)).limit(1);
    return { publicId: row.publicId };
  });
}

// Mail a customer the "set your password" verification link (same one checkout
// sends). Throws — never a candidate to swallow silently, since the only
// callers are best-effort wrappers (checkout) or an admin action that must
// surface failure to the caller (resend button).
export async function sendAccountSetupEmail(email: string): Promise<void> {
  const [u] = await db
    .select({ password: account.password })
    .from(users)
    .leftJoin(account, and(eq(account.userId, users.id), eq(account.providerId, "credential")))
    .where(eq(users.email, email))
    .limit(1);
  if (!u) throw new NotFoundError("Customer not found");
  if (u.password) throw new ValidationError("This customer already has a password set");
  // Absolute callback URL: a relative one makes better-auth infer the origin
  // from the request, fragile behind a proxy — BETTER_AUTH_URL is the same
  // value baseURL is built from.
  const origin = appOrigin();
  await auth.api.sendVerificationEmail({ body: { email, callbackURL: `${origin}/set-password` } });
}

// Admin invite: a "Welcome" email whose link signs the customer straight into
// /me. Unlike sendAccountSetupEmail this works for an already-verified address
// (better-auth's sendVerificationEmail silently skips those) and needs no
// password — email code is how customers sign in. Customer accounts only: the
// customers page must never mint a sign-in link for a staff account.
async function assertCustomerEmail(email: string): Promise<void> {
  const [u] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.email, email.toLowerCase()))
    .limit(1);
  if (!u) throw new NotFoundError("Customer not found");
  if (!isCustomerRole(u.role)) throw new ValidationError("This email belongs to a staff account");
}

export async function sendCustomerInvite(email: string): Promise<void> {
  await assertCustomerEmail(email);
  await sendCustomerInviteLink(email);
}

// "Pending" = a customer account that has never used its email AND has never
// been sent the welcome email. Once an invite is queued or sent they drop out,
// so pressing "Invite all pending" twice never mails anyone twice; a resend is
// a deliberate per-row action. A failed send counts as not sent.
// A bounced or complained address (suppression scope "all") is skipped: mailing
// it again in bulk is what gets an SES account paused.
const pendingInvite = and(
  eq(users.role, "user"),
  eq(users.status, "active"),
  eq(users.emailVerified, false),
  isNotNull(users.email),
  sql`not exists (select 1 from ${messageSuppression} s where s.address = ${users.email} and s.channel = 'email' and s.scope = 'all')`,
  sql`not ${inviteAlreadySent(users.email)}`,
);

/** Pending invitees. Under the flag Relay's all-stream suppressions drop out too (the engine table is in the SQL). */
async function pendingEmails(): Promise<string[]> {
  const rows = await db.select({ email: users.email }).from(users).where(pendingInvite);
  const emails = rows.flatMap((r) => (r.email ? [r.email] : []));
  if (!emailViaRelay()) return emails;
  const suppressed = await suppressedEmails(emails);
  return emails.filter((e) => !suppressed.has(e.trim().toLowerCase()));
}

export async function countPendingInvites(): Promise<number> {
  if (!emailViaRelay()) return db.$count(users, pendingInvite);
  return (await pendingEmails()).length;
}

/**
 * One-off bulk invite, sent straight away (no queue) — staff wait on a loader.
 * Sequential on purpose: SES allows ~14/s shared across apps, and one at a
 * time stays under it. A failure is counted and skipped, never stops the rest.
 */
export async function invitePendingCustomers(): Promise<{ sent: number; failed: number }> {
  const emails = await pendingEmails();
  let sent = 0;
  let failed = 0;
  for (const email of emails) {
    try {
      await sendCustomerInviteLink(email);
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

export async function customerInviteUrl(email: string): Promise<string> {
  await assertCustomerEmail(email);
  return createCustomerInviteUrl(email);
}

export async function findExistingByContact(phone: string | null, email?: string | null) {
  // Raw equality against the stored canonical values (phone is E.164, email is
  // lowercased on write) so the users_phone_unique / users_email_unique indexes
  // are usable — a lower() wrap forced a seq scan.
  const conds = phone ? [eq(users.phone, phone)] : [];
  if (email) conds.push(eq(users.email, email.toLowerCase()));
  if (conds.length === 0) return null;
  const [row] = await db
    .select({ publicId: users.publicId, name: users.name })
    .from(users)
    .where(and(eq(users.role, "user"), or(...conds)))
    .limit(1);
  return row ? { publicId: row.publicId, fullName: row.name ?? "Customer" } : null;
}

// Staff typeahead: find customers by a name, phone or email fragment. Light rows for a
// picker — publicId + contact only. Empty for <2 chars so a keystroke never scans.
export async function searchCustomers(query: string) {
  const q = query.trim();
  if (q.length < 2) return [];
  // Per word, any order, so "kumar ram" and "ram  kumar" both find "Ram Kumar".
  const words = q.split(/\s+/).map((w) => `%${w}%`);
  return db
    .select({ publicId: users.publicId, fullName: users.name, phone: users.phone, email: users.email })
    .from(users)
    .where(and(eq(users.role, "user"), ...words.map((like) => or(ilike(users.name, like), ilike(users.phone, like), ilike(users.email, like)))))
    .orderBy(users.name)
    .limit(8);
}

export type CustomerRow = {
  publicId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  latestStatus: string | null;
  latestOrderAt: number | null;
  /** All orders the customer placed, cancelled included. */
  orderCount: number;
  /** Sum of settled payments (PAID) across all their orders, as a numeric string. Null without finance:read. */
  totalPaid: string | null;
  /** Complimentary tiffins staff gave across all orders. */
  freeTiffins: number;
  cancelledOrders: number;
  /** ISO date of the last tiffin OptimoRoute or staff confirmed delivered. */
  lastDelivered: string | null;
  // True once they've proven the email (invite link, checkout verify link, or
  // an email-code sign-in) — i.e. they've used the account. Not "has a
  // password": customers sign in by email code and may never set one.
  joined: boolean;
  /** Latest welcome email and latest menu reminder, for the row's status icons. */
  lastInvite: SendState | null;
  lastReminder: SendState | null;
};

const sendStateJson = sql`json_build_object('status', o.status, 'at', o.created_at, 'deliveredAt', o.delivered_at, 'openedAt', o.opened_at)`;
// Under the flag the rows are relay_outbox ones; `key` lets Relay's state overlay them, then it is dropped.
type RelaySendRow = (SendState & { key?: string }) | null;
const relaySendJson = sql`json_build_object('status', o.status, 'at', o.created_at, 'deliveredAt', null, 'openedAt', null, 'key', o.idempotency_key)`;
const relayLastInvite = sql`(select ${relaySendJson} from ${relayOutbox} o
  where o.event = ${CUSTOMER_INVITATION_EVENT} and o.recipient_email = ${users.email}
  order by o.created_at desc limit 1)`;
const relayLastReminder = sql`(select ${relaySendJson} from ${relayOutbox} o
  where o.payload->>'event' = ${MENU_REMINDER_KEY} and o.recipient_id = ${users.id}
  order by o.created_at desc limit 1)`;
const engineLastReminder = sql`(select ${sendStateJson} from ${notificationOutbox} o
  join ${campaign} c on c.id = o.campaign_id and (c.system_key = ${MENU_REMINDER_KEY} or c.system_key like ${MENU_REMINDER_KEY + ":%"})
  where o.channel = 'email' and o.recipient_id = ${users.id}
  order by o.created_at desc limit 1)`;

export type { CustomerSortColumn } from "@/lib/customers/customer-list-keys";

// Server-side unified filters (Condition) + offset pagination + unpaginated
// total — mirrors ordersService.listOrdersPage / inquiriesService.listForPipeline.
// Filterable facets (name/phone/createdAt) all live on the base `users` table, so
// a plain columnResolver suffices. The rows query left-joins + groups by orders
// (nullable, aggregated into orderCount/latestStatus only — never filtered), so
// the count runs on the base `users` table alone with the identical `where`;
// grouping by users.id means the leftJoin fan-out can't inflate a plain count
// either way, but skipping the join keeps the count query cheap.
export async function listCustomersPage(
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<CustomerSortColumn> = { column: "latestOrder", dir: "desc" },
  customFilters?: {
    planCompletesInDays?: number;
    activePlan?: "yes" | "no";
    customerType?: "none" | "ordered" | "new" | "repeat";
    latestStatus?: string;
    /** Only customers with an order created in this epoch-ms window; either end may be open. */
    orderedIn?: { from?: number; to?: number };
  },
  // Lifetime paid is finance data: null unless the caller holds finance:read.
  opts: { withPayments?: boolean } = {},
): Promise<Page<CustomerRow>> {
  const planCompletionSubquery = sql<string>`(
    select max(d.delivery_date)
    from ${deliveries} d
    join ${orders} o on o.id = d.order_id
    where o.user_id = ${users.id} and o.status = 'active'
  )`;

  let extraWhere;
  if (customFilters?.planCompletesInDays !== undefined) {
    extraWhere = sql`${planCompletionSubquery} between current_date and current_date + cast(${customFilters.planCompletesInDays} || ' days' as interval)`;
  }

  const hasRunning = sql`exists (select 1 from ${orders} o where o.user_id = ${users.id} and o.status in (${sql.join(RUNNING.map((v) => sql`${v}`), sql`, `)}))`;
  // Same non-cancelled definition the Customers KPI cards use for With orders / Repeat / No order yet.
  const liveOrderCount = sql`(select count(*) from ${orders} o where o.user_id = ${users.id} and o.status <> 'cancelled')`;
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
    ? sql`(select o.status from ${orders} o where o.user_id = ${users.id} order by o.created_at desc limit 1) = ${f.latestStatus}`
    : undefined;

  const oi = f?.orderedIn;
  const orderedInWhere = oi && (oi.from != null || oi.to != null)
    ? sql`exists (select 1 from ${orders} o where o.user_id = ${users.id}
        ${oi.from != null ? sql`and o.created_at >= ${oi.from}` : sql``} ${oi.to != null ? sql`and o.created_at <= ${oi.to}` : sql``})`
    : undefined;

  const where = and(
    eq(users.role, "user"),
    orderedInWhere,
    activePlanWhere,
    customerTypeWhere,
    latestStatusWhere,
    conditionToSql(
      condition,
      columnResolver({
        name: users.name,
        phone: users.phone,
        email: users.email,
        createdAt: users.createdAt,
      }),
    ),
    extraWhere,
  );

  // Correlated per row; payments/deliveries are reached through the customer's orders.
  const totalPaid = sql<string>`(select coalesce(sum(p.amount), 0) from ${payments} p join ${orders} o on o.id = p.order_id
    where o.user_id = ${users.id} and p.status in (${sql.join(PAID.map((v) => sql`${v}`), sql`, `)}))`;
  const latestOrderAt = sql<number | null>`max(${orders.createdAt})`.mapWith((v) => (v == null ? null : Number(v)));
  // Delivered = still scheduled and confirmed (same rule as tiffin-counts.ts).
  const lastDelivered = sql<string | null>`(select max(d.delivery_date) from ${deliveries} d join ${orders} o on o.id = d.order_id
    where o.user_id = ${users.id} and d.status = 'scheduled' and d.optimo_completion_status = 'success')`;
  const freeTiffins = sql<number>`cast(coalesce(sum(${orders.complimentaryTiffins}), 0) as int)`;
  const cancelledOrders = sql<number>`cast(count(${orders.id}) filter (where ${orders.status} = 'cancelled') as int)`;
  const SORT_COL = {
    name: users.name,
    email: users.email,
    phone: users.phone,
    paid: totalPaid,
    free: freeTiffins,
    cancelled: cancelledOrders,
    latestOrder: sql`max(${orders.createdAt})`,
    lastDelivered,
  } as const;
  // Ranking by lifetime spend leaks finance data, so a viewer without finance:read sorts by latest order instead.
  const sortKey = !opts.withPayments && sort.column === "paid" ? "latestOrder" : sort.column;
  const col = SORT_COL[sortKey] ?? users.name;

  // Page ids first: only the sort column runs for every customer. The correlated columns below
  // (paid, last delivered, invite, reminder) then run for the page's rows instead of all of them.
  const [pageIds, [{ count }]] = await Promise.all([
    db
      .select({ id: users.id })
      .from(users)
      .leftJoin(orders, eq(orders.userId, users.id))
      .where(where)
      .groupBy(users.id)
      .orderBy(...pageOrder(sort.dir, col, users.id))
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)),
    db
      .select({ count: sql<number>`cast(count(*) as int)` })
      .from(users)
      .where(where),
  ]);
  if (pageIds.length === 0) return { items: [], page: page.page, size: page.size, total: count };

  const detail = await db
      .select({
        id: users.id,
        publicId: users.publicId,
        name: users.name,
        email: users.email,
        phone: users.phone,
        latestStatus: sql<string | null>`(array_agg(${orders.status} order by ${orders.createdAt} desc))[1]`,
        latestOrderAt,
        orderCount: sql<number>`cast(count(${orders.id}) as int)`,
        totalPaid: opts.withPayments ? totalPaid : sql<null>`null`,
        freeTiffins,
        cancelledOrders,
        lastDelivered,
        joined: users.emailVerified,
        // Correlated, but only for the page's rows (25ish). The invite row carries
        // only an address (no account id on it), hence the email match.
        // ponytail: unindexed recipient_email scan per row; add an index if the outbox grows large.
        // Under the flag Relay's row wins, and the engine row covers sends from before the flip.
        lastInvite: sql<RelaySendRow>`${emailViaRelay() ? sql`coalesce(${relayLastInvite}, ${lastInviteState(users.email, sendStateJson)})` : lastInviteState(users.email, sendStateJson)}`,
        lastReminder: sql<RelaySendRow>`${emailViaRelay() ? sql`coalesce(${relayLastReminder}, ${engineLastReminder})` : engineLastReminder}`,
      })
      .from(users)
      .leftJoin(orders, eq(orders.userId, users.id))
      .where(inArray(users.id, pageIds.map((r) => r.id)))
      .groupBy(users.id, users.publicId, users.name, users.email, users.phone);
  const relay = emailViaRelay()
    ? await deliveryState(detail.flatMap((d) => [d.lastInvite?.key, d.lastReminder?.key]).filter((k): k is string => !!k))
    : null;
  const byId = new Map(
    detail.map(({ id, ...row }) => [
      id,
      relay ? { ...row, lastInvite: relaySendState(row.lastInvite, relay), lastReminder: relaySendState(row.lastReminder, relay) } : row,
    ]),
  );
  const items = pageIds.flatMap((r) => byId.get(r.id) ?? []);

  return { items, page: page.page, size: page.size, total: count };
}

// Serializable order row for the customer's own dashboard. Carries plan + meal
// size names and pricing so the self-view never needs a follow-up read, and
// never exposes an internal bigint id (publicId only).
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

// Live-status precedence for "the subscription that matters now": an active plan
// wins over a paused one, then waitlisted, then pending; a cancelled order is the
// fallback of last resort. Orders arrive newest-first, so ties resolve to the most
// recent of the winning status.
const SUBSCRIPTION_RANK: Record<string, number> = {
  active: 0, paused: 1, waitlisted: 2, pending: 3, cancelled: 4,
};

// Resolves the user public_id to the internal id here so totalSpent can run on the bigint while the
// returned shape stays public_id-only and serializable for the client.
export async function getCustomerDashboard(userPublicId: string): Promise<CustomerDashboard> {
  const [user] = await db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.publicId, userPublicId))
    .limit(1);
  if (!user || !isCustomerRole(user.role)) throw new NotFoundError("Customer not found");

  const [orderRows, totalSpent] = await Promise.all([
    db
      .select({
        publicId: orders.publicId,
        deploymentId: orders.deploymentId,
        planName: plans.name,
        mealSizeName: mealSizes.name,
        durationWeeks: orders.durationWeeks,
        perTiffinPrice: orders.perTiffinPrice,
        total: orders.total,
        status: orders.status,
        startDate: orders.startDate,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(plans, eq(orders.planId, plans.id))
      .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
      .where(eq(orders.userId, user.id))
      .orderBy(desc(orders.createdAt)),
    ledgerService.totalSpent(user.id),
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

/**
 * Scheduled deliveries from `fromIso` on that ship somewhere other than the order's own
 * address — a customer's "send tomorrow's tiffin to the office" override. Staff check
 * this first when a customer calls about a drop, so it belongs on the 360 page and not
 * only inside one order's calendar.
 */
export async function upcomingAddressChanges(userId: bigint, fromIso: string) {
  return db
    .select({
      deliveryPublicId: deliveries.publicId,
      deliveryDate: deliveries.deliveryDate,
      orderPublicId: orders.publicId,
      deploymentId: orders.deploymentId,
      fullName: deliveries.fullName,
      addressLine: deliveries.addressLine,
      city: deliveries.city,
      postalCode: deliveries.postalCode,
      orderLine: orders.addressLine,
      orderUnit: orders.addressUnit,
      orderCity: orders.city,
      orderPostalCode: orders.postalCode,
    })
    .from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .where(and(
      eq(orders.userId, userId),
      eq(deliveries.status, "scheduled"),
      // Only real one-day re-addresses carry addressId. Rows frozen with the plan's old address when
      // the plan moved (address-propagation freezeInheriting) have a line but no addressId.
      isNotNull(deliveries.addressId),
      gte(deliveries.deliveryDate, fromIso),
    ))
    .orderBy(asc(deliveries.deliveryDate))
    .limit(50);
}

type AddressAudit = { operation: string; changes: unknown; label: string; actor: string | null; byCustomer: boolean };

/** One line for an address-book change in the staff timeline. Customers never see this. */
export function addressEventLabel(e: AddressAudit): string {
  const c = (e.changes ?? {}) as { label?: string; addressLine?: string; addressUnit?: string | null; city?: string; postalCode?: string; isDefault?: boolean };
  const where = formatAddressLine(c);
  const name = c.label ?? e.label;
  const what =
    e.operation === "create" ? `Address added: "${name}" ${where}`
    : e.operation === "delete" ? `Address removed: "${e.label}"`
    : c.isDefault && !c.addressLine ? `"${e.label}" made the default address`
    : `Address "${name}" changed to ${where}`;
  return `${what} · by ${e.byCustomer ? "customer" : e.actor ?? "system"}`;
}

const walletActor = alias(users, "wallet_actor");
const STAFF_WALLET_SOURCES = new Set(["manual_broadcast", "adjustment"]);

/** Coin credits/debits for the staff timeline. Lapsed checkout holds never moved coins, so they are left out. */
export async function walletTimeline(userId: bigint) {
  const rows = await db
    .select({ publicId: walletLedger.publicId, direction: walletLedger.direction, coins: walletLedger.coins, sourceType: walletLedger.sourceType, memo: walletLedger.memo, at: walletLedger.createdAt, actor: walletActor.name })
    .from(walletLedger)
    .leftJoin(walletActor, eq(walletActor.id, walletLedger.createdBy))
    .where(and(eq(walletLedger.userId, userId), unexpired(walletLedger, Date.now())));
  return rows.map((r) => {
    // Give coins grants saved before 2026-10-28 have no created_by.
    const by = r.actor ?? (STAFF_WALLET_SOURCES.has(r.sourceType) ? "staff (not recorded)" : null);
    const label = [
      `${r.direction === "credit" ? "+" : "−"}${r.coins} coins · ${walletEntryLabel(r.sourceType)}`,
      r.memo ? `"${r.memo}"` : null,
      by ? `by ${by}` : null,
    ].filter(Boolean).join(" · ");
    return { id: `wallet:${r.publicId}`, kind: "wallet" as const, label, at: r.at };
  });
}

/** Address-book changes (staff or customer) from the audit log, archived addresses included. */
export async function addressTimeline(userId: bigint) {
  const book = await db.select({ publicId: customerAddresses.publicId, label: customerAddresses.label })
    .from(customerAddresses).where(eq(customerAddresses.userId, userId));
  if (!book.length) return [];
  const labelOf = new Map(book.map((b) => [b.publicId, b.label]));
  const rows = await db.select({ publicId: auditLog.publicId, entityPublicId: auditLog.entityPublicId, operation: auditLog.operation, changes: auditLog.changes, at: auditLog.createdAt, by: auditLog.createdBy, actor: users.name })
    .from(auditLog).leftJoin(users, eq(users.id, auditLog.createdBy))
    .where(and(eq(auditLog.entity, "customer_addresses"), inArray(auditLog.entityPublicId, book.map((b) => b.publicId))));
  return rows.map((r) => ({
    id: `address:${r.publicId}`,
    kind: "address" as const,
    label: addressEventLabel({ operation: r.operation, changes: r.changes, label: labelOf.get(r.entityPublicId) ?? "", actor: r.actor, byCustomer: r.by === userId }),
    at: Number(r.at),
  }));
}

/** Plan and one-day address changes on this customer's orders (staff or customer). */
export async function planAddressTimeline(userId: bigint, orderRows: { id: bigint; publicId: string; deploymentId: string }[]) {
  if (!orderRows.length) return [];
  const byId = new Map(orderRows.map((o) => [o.id, o]));
  const rows = await db.select({ publicId: orderActivities.publicId, orderId: orderActivities.orderId, note: orderActivities.note, at: orderActivities.createdAt, by: orderActivities.createdBy, actor: users.name })
    .from(orderActivities).leftJoin(users, eq(users.id, orderActivities.createdBy))
    .where(and(
      inArray(orderActivities.orderId, orderRows.map((o) => o.id)),
      or(
        eq(orderActivities.type, "delivery_address_changed"),
        and(eq(orderActivities.type, "note"), like(orderActivities.note, "Delivery address changed%")),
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

/** Profile fields for the customer header and profile card (customer:read). */
export async function getCustomerProfile(userPublicId: string) {
  const [user] = await db
    .select({
      id: users.id,
      publicId: users.publicId,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      phone: users.phone,
      role: users.role,
      createdAt: users.createdAt,
      addressLine: users.addressLine,
      city: users.city,
      province: users.province,
      postalCode: users.postalCode,
      locale: users.locale,
    })
    .from(users)
    .where(eq(users.publicId, userPublicId))
    .limit(1);
  if (!user || !isCustomerRole(user.role)) throw new NotFoundError("Customer not found");
  return user;
}

/** A customer's orders, newest first (order:read). paymentStatus is finance data, so it is filled only when `withPayments`. */
export async function getCustomerOrders(userId: bigint, { withPayments }: { withPayments: boolean }) {
  const orderRows = await db
    .select({
      id: orders.id,
      publicId: orders.publicId,
      deploymentId: orders.deploymentId,
      fullName: orders.fullName,
      city: orders.city,
      addressLine: orders.addressLine,
      addressUnit: orders.addressUnit,
      postalCode: orders.postalCode,
      deliveryInstructions: orders.deliveryInstructions,
      status: orders.status,
      startDate: orders.startDate,
      total: orders.total,
      createdAt: orders.createdAt,
      // Named so the subscription switcher on this page can label an order the way
      // staff talk about it ("Veg"), not just by its deployment id.
      planName: plans.name,
    })
    .from(orders)
    .innerJoin(plans, eq(orders.planId, plans.id))
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt));
  const ids = orderRows.map((o) => o.id);
  const [statusByOrder, paidByOrder] = withPayments
    ? await Promise.all([planPaymentStatuses(ids), paidPerOrder(ids)])
    : [new Map<string, string>(), new Map<string, number>()];
  // paid/due are finance data: null without withPayments. Same "settled" rule as the list's Total paid.
  return orderRows.map((o) => {
    const paid = withPayments ? (paidByOrder.get(o.id.toString()) ?? 0) : null;
    const due = paid == null || o.status === "cancelled" ? null : Math.max(0, Math.round((Number(o.total) - paid) * 100) / 100);
    return { ...o, paymentStatus: statusByOrder.get(o.id.toString()) ?? null, paid, due };
  });
}

/** Settled (PAID) payment amounts per order, add-on payments included. */
async function paidPerOrder(orderIds: bigint[]) {
  const out = new Map<string, number>();
  if (!orderIds.length) return out;
  const rows = await db
    .select({ orderId: payments.orderId, paid: sql<string>`coalesce(sum(${payments.amount}), 0)` })
    .from(payments)
    .where(and(inArray(payments.orderId, orderIds), inArray(payments.status, [...PAID])))
    .groupBy(payments.orderId);
  for (const r of rows) out.set(r.orderId.toString(), Number(r.paid));
  return out;
}

/** Newest plan-payment status per order; add-on requests are not the plan's payment. */
async function planPaymentStatuses(orderIds: bigint[]) {
  const statusByOrder = new Map<string, string>();
  if (!orderIds.length) return statusByOrder;
  const rows = await db
    .select({ orderId: payments.orderId, status: payments.status, addonRequest: payments.addonRequest })
    .from(payments)
    .where(inArray(payments.orderId, orderIds))
    .orderBy(desc(payments.createdAt));
  for (const p of rows) {
    if (!p.addonRequest && !statusByOrder.has(p.orderId.toString())) statusByOrder.set(p.orderId.toString(), p.status);
  }
  return statusByOrder;
}

/** Payment totals, the last confirmed delivery and the order count (finance:read). */
export async function getCustomerPayments(userId: bigint) {
  const orderIds = (await db.select({ id: orders.id }).from(orders).where(eq(orders.userId, userId))).map((o) => o.id);
  const paymentRows = orderIds.length
    ? await db
        .select({
          orderId: payments.orderId,
          status: payments.status,
          method: payments.method,
          amount: payments.amount,
          capturedAt: payments.capturedAt,
          createdAt: payments.createdAt,
          addonRequest: payments.addonRequest,
        })
        .from(payments)
        .where(inArray(payments.orderId, orderIds))
        .orderBy(desc(payments.createdAt))
    : [];
  // Delivered = still scheduled and confirmed by OptimoRoute or staff (same rule as tiffin-counts.ts).
  const lastDeliveredDate = orderIds.length
    ? await db
        .select({ date: sql<string | null>`max(${deliveries.deliveryDate})` })
        .from(deliveries)
        .where(and(inArray(deliveries.orderId, orderIds), eq(deliveries.status, "scheduled"), eq(deliveries.optimoCompletionStatus, "success")))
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

/** Lifetime billed total and first order date for the header (finance:read). */
export async function getCustomerSpend(userId: bigint) {
  const rows = await db.select({ total: orders.total, createdAt: orders.createdAt }).from(orders).where(eq(orders.userId, userId));
  return {
    lifetimeSpend: rows.reduce((sum, o) => sum + Number(o.total), 0),
    firstOrderAt: rows.reduce<number | null>((first, o) => (first == null || o.createdAt < first ? o.createdAt : first), null),
  };
}

/** Inquiries linked to this customer by customer_id (inquiry:read). */
export async function getCustomerInquiries(userId: bigint) {
  return db
    .select({
      publicId: inquiries.publicId,
      fullName: inquiries.fullName,
      phone: inquiries.phone,
      stage: inquiries.stage,
      source: leadSources.label,
      createdAt: inquiries.createdAt,
    })
    .from(inquiries)
    .innerJoin(leadSources, eq(inquiries.sourceId, leadSources.id))
    .where(eq(inquiries.customerId, userId))
    .orderBy(desc(inquiries.createdAt));
}

export function inquiryTimeline(rows: Awaited<ReturnType<typeof getCustomerInquiries>>) {
  return rows.map((i) => ({ id: `inquiry:${i.publicId}`, kind: "inquiry" as const, label: `Inquiry from ${displayName(i)} (${i.stage})`, at: i.createdAt }));
}

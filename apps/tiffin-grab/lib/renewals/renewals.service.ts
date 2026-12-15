import { orgScope, type Visible } from "@/lib/tenant/org-scope";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, asc, desc, eq, ilike, inArray, like, or, sql } from "drizzle-orm";
import { UNPAID } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { db } from "@/db/client";
import { deliveries, ledgerEntries, mealSizes, messageSuppression, notificationOutbox, orders, payments, plans, relayOutbox, tickets, users, walletLedger } from "@/db/schema";
import { unexpired } from "@foundry/wallet";
import { renewalQueueFilter, type PlanType, type RenewalQueue, type RenewalRange, type RenewalsFilter } from "@/lib/renewals/filters";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { lastTiffinSql, type RenewalStatus } from "@/lib/orders/queries";
import { DAY_MS, daysBetween } from "@foundry/commons/util/dates";
import { getTrackRows, latestTrackActivities, listTrackActivities, type TrackActivity, type TrackRow } from "./renewal-tracking.service";
import type { TrackStatus } from "@/lib/renewals/status";
import type { LostReason } from "../inquiries/lost-reason";
import { walletBalanceSql } from "@/lib/wallet/balance-sql";
import { netSpendSql } from "@/lib/payments/net-spend-sql";
import { pageRows } from "@foundry/commons";
import { loadPlanFacts, ownerIdOf, visibleTo, type PlanFact } from "./renewal-facts";
import { renewalMatches, renewalOrder } from "./renewal-filter";
import { emailViaRelay } from "@/lib/runtime/env";
import { deliveryState, engineStatus, relayAllStreamReason } from "@/lib/relay/delivery-state";
import {
  computePrevTotals,
  NO_TRACK,
  parseRenewalReminders,
  reminderDelivery,
  summarizeRenewalCounts,
  withBookingEntry,
  type DayBounds,
  type EmailBlock,
  type ReminderDelivery,
  type RenewalReminder,
  type TrackQueueCounts,
} from "./renewals.service.pure";

export { reminderDelivery, type DayBounds, type EmailBlock, type ReminderDelivery, type RenewalReminder, type TrackQueueCounts };

// Last 50 renewal reminders to one customer. With email via Relay, relay_outbox rows (Relay's delivery state wins) are
// merged with the older engine rows.
async function reminderRowsFor(userId: bigint) {
  const engine = await db
    .select({
      sentAt: notificationOutbox.createdAt,
      status: notificationOutbox.status,
      key: notificationOutbox.dedupeKey,
      deliveredAt: notificationOutbox.deliveredAt,
      error: notificationOutbox.lastError,
    })
    .from(notificationOutbox)
    .where(and(eq(notificationOutbox.recipientId, userId), like(notificationOutbox.dedupeKey, "renewal:%")))
    .orderBy(desc(notificationOutbox.createdAt))
    .limit(50);
  if (!emailViaRelay()) return engine;
  const local = await db
    .select({ key: relayOutbox.idempotencyKey, sentAt: relayOutbox.createdAt, status: relayOutbox.status, error: relayOutbox.lastError })
    .from(relayOutbox)
    .where(and(eq(relayOutbox.recipientId, userId), like(relayOutbox.idempotencyKey, "renewal:%")))
    .orderBy(desc(relayOutbox.createdAt))
    .limit(50);
  const state = await deliveryState(local.map((r) => r.key));
  const relay = local.map((r) => {
    const s = state.get(r.key);
    const raw = s?.status ?? r.status;
    const error = s?.error ?? r.error;
    // A relay skip reads as the engine's: status sent, error "skipped: ...".
    return { sentAt: r.sentAt, status: engineStatus(raw), key: r.key, deliveredAt: s?.deliveredAt ?? null, error: raw === "skipped" ? `skipped: ${error ?? ""}` : error };
  });
  return [...relay, ...engine].sort((a, b) => Number(b.sentAt) - Number(a.sentAt)).slice(0, 50);
}

export type RenewalRow = {
  orderPublicId: string;
  /** Opens the customer's renewal page. Null only for an order with no account. */
  customerPublicId: string | null;
  code: string;
  customerName: string;
  phone: string | null;
  planName: string;
  mealSize: string;
  lastTiffin: string | null;
  planTotal: string;
  /** Computed renewal status (what the next plan did), not the staff track status. */
  status: RenewalStatus;
  trial: boolean;
  /** Effective staff track status; null is New. */
  track: TrackStatus | null;
  trackSource: "staff" | "auto" | null;
  lostReason: LostReason | null;
  nextFollowUpAt: number | null;
  /** When the next plan was booked (renewed date); null when nothing later is booked. */
  laterBookedAt: number | null;
  /** Latest activity, any type except a status change with no note. */
  lastActivity: { type: TrackActivity["type"]; note: string | null; at: number } | null;
  /** Facts, not predictions: earlier paid plans, held or paused days on this plan, unresolved tickets. */
  priorPlans: number;
  holds: number;
  openTickets: number;
  walletCoins: number;
  totalSpent: string;
  prevOrderTotal: string | null;
};

export type RenewalCounts = { plans: number; renewed: number; renewedNotPaid: number; notRenewed: number; lapsed: number };

const running = sql`${orders.status} in ('active', 'paused')`;

export const renewalSelect = {
  id: orders.id,
  userId: orders.userId,
  orderPublicId: orders.publicId,
  customerPublicId: users.publicId,
  code: orders.deploymentId,
  customerName: orders.fullName,
  phone: users.phone,
  planName: plans.name,
  mealSize: mealSizes.name,
  lastTiffin: sql<string | null>`${lastTiffinSql}`,
  planTotal: orders.total,
  trial: sql<boolean>`${orders.trialLength} is not null`,
  priorPlans: sql<number>`(select cast(count(*) as int) from ${orders} as prior where prior.user_id = ${orders.userId} and prior.id <> ${orders.id} and prior.trial_length is null and prior.status in ('active', 'paused', 'completed') and prior.start_date < ${orders.startDate} and exists (select 1 from ${plans} as pp, ${plans} as cp where pp.id = prior.plan_id and cp.id = ${orders.planId} and pp.food_category = cp.food_category))`,
  holds: sql<number>`(select cast(count(*) as int) from ${deliveries} as d where d.order_id = ${orders.id} and d.status in ('skipped', 'paused'))`,
  openTickets: sql<number>`(select cast(count(*) as int) from ${tickets} as t where t.raised_by = ${orders.userId} and t.status not in ('resolved', 'closed'))`,
};

export async function hydrateRenewalRows(
  rows: {
    id: bigint;
    userId: bigint | null;
    orderPublicId: string;
    customerPublicId: string | null;
    code: string;
    customerName: string;
    phone: string | null;
    planName: string;
    mealSize: string;
    lastTiffin: string | null;
    planTotal: string;
    status: RenewalStatus;
    trial: boolean;
    priorPlans: number;
    holds: number;
    openTickets: number;
  }[],
): Promise<RenewalRow[]> {
  const orderIds = rows.map((r) => r.orderPublicId);
  const [money, tracks, latest] = await Promise.all([
    renewalMoney(rows.map((r) => ({ id: r.id, userId: r.userId }))),
    getTrackRows(orderIds),
    latestTrackActivities(orderIds),
  ]);
  return rows.map(({ id, userId, ...r }) => {
    const uid = userId?.toString();
    const track = tracks.get(r.orderPublicId);
    return {
      ...r,
      walletCoins: uid ? (money.walletByUser.get(uid) ?? 0) : 0,
      totalSpent: uid ? (money.spentByUser.get(uid) ?? "0.00") : "0.00",
      prevOrderTotal: money.prevTotalByOrder.get(id.toString()) ?? null,
      track: track?.status ?? null,
      trackSource: track?.source ?? null,
      lostReason: track?.lostReason ?? null,
      nextFollowUpAt: track?.nextFollowUpAt ?? null,
      laterBookedAt: track?.laterBookedAt ?? null,
      lastActivity: latest.get(r.orderPublicId) ?? null,
    };
  });
}

async function scopedFacts(visible: Visible, owner: string | null | undefined) {
  const [facts, ownerId] = await Promise.all([
    loadPlanFacts(),
    owner && owner !== UNASSIGNED_OWNER ? ownerIdOf(owner) : Promise.resolve(null),
  ]);
  return { facts: facts.filter(visibleTo(visible)), ownerId };
}

async function renewalRowsFor(picked: readonly PlanFact[]): Promise<RenewalRow[]> {
  if (!picked.length) return [];
  const found = await db
    .select(renewalSelect)
    .from(orders)
    .innerJoin(plans, eq(orders.planId, plans.id))
    .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
    .leftJoin(users, eq(orders.userId, users.id))
    .where(inArray(orders.id, picked.map((p) => p.id)));
  const byId = new Map(found.map((r) => [String(r.id), r]));
  return hydrateRenewalRows(picked.flatMap((p) => {
    const row = byId.get(String(p.id));
    return row ? [{ ...row, status: p.renewal }] : [];
  }));
}

async function matchingPlans(visible: Visible, f: RenewalsFilter, today: string, range: RenewalRange, day: DayBounds): Promise<PlanFact[]> {
  const { facts, ownerId } = await scopedFacts(visible, f.owner);
  return facts.filter(renewalMatches(f, { today, range, day, ownerId })).sort(renewalOrder(today));
}

/** Plans that ran (running or finished) in the top date range, narrowed by the optional Ending / Ended windows, Status and search. */
export async function listRenewals(
  visible: Visible,
  f: RenewalsFilter,
  today: string,
  page: PageRequest,
  range: RenewalRange,
  day: DayBounds,
): Promise<Page<RenewalRow>> {
  if (visible !== "all" && visible.length === 0) return { items: [], page: page.page, size: page.size, total: 0 };
  const one = pageRows(await matchingPlans(visible, f, today, range, day), page);
  return { ...one, items: await renewalRowsFor(one.items) };
}

export async function listRenewalsForExport(visible: Visible, f: RenewalsFilter, today: string, range: RenewalRange, day: DayBounds): Promise<RenewalRow[]> {
  if (visible !== "all" && visible.length === 0) return [];
  return renewalRowsFor(await matchingPlans(visible, f, today, range, day));
}

export async function countRenewals(visible: Visible, type: PlanType | null, today: string, range: RenewalRange): Promise<RenewalCounts> {
  if (visible !== "all" && visible.length === 0) return { plans: 0, renewed: 0, renewedNotPaid: 0, notRenewed: 0, lapsed: 0 };
  return summarizeRenewalCounts((await scopedFacts(visible, null)).facts, type, today, range);
}

/** The Inquiries Renewals queues: the follow-up lists ignore the top range (as listRenewals does), Open and Closed use it. */
export async function countTrackQueues(visible: Visible, filter: RenewalsFilter, today: string, range: RenewalRange, day: DayBounds): Promise<TrackQueueCounts> {
  if (visible !== "all" && visible.length === 0) return { renew: 0, due: 0, overdue: 0, upcoming: 0, open: 0, closed: 0 };
  const base = { ...filter, type: null, ending: null, ended: null, status: null, renewed: null };
  const { facts, ownerId } = await scopedFacts(visible, filter.owner);
  const count = (queue: RenewalQueue) => {
    const keep = renewalMatches({ ...base, ...renewalQueueFilter(queue) }, { today, range, day, ownerId });
    return facts.reduce((n, p) => n + (keep(p) ? 1 : 0), 0);
  };
  return { renew: count("renew"), due: count("due"), overdue: count("overdue"), upcoming: count("upcoming"), open: count("open"), closed: count("closed") };
}

/** A plan that follows an earlier running or finished plan of the same customer: a renewal. */
// The mirror of laterOrderSql: an earlier plan that this one outlasts (a parallel plan that ends first is not one).
const isRenewalSql = sql`exists (select 1 from ${orders} as prior where prior.user_id = ${orders.userId} and prior.id <> ${orders.id} and prior.status in ('active', 'paused', 'completed') and prior.start_date < ${orders.startDate} and (select food_category from ${plans} where ${plans.id} = prior.plan_id) = (select food_category from ${plans} where ${plans.id} = ${orders.planId}) and coalesce((select max(pd.delivery_date) from ${deliveries} as pd where pd.order_id = prior.id and pd.status <> 'cancelled'), '9999-12-31') <= coalesce(${lastTiffinSql}, '9999-12-31'))`;
const notCancelled = sql`${orders.status} <> 'cancelled'`;

export type RenewedCustomerRow = {
  customerPublicId: string;
  customerName: string;
  phone: string | null;
  plans: number;
  renewals: number;
  lastRenewedAt: number;
  currentMealSize: string | null;
  currentLastTiffin: string | null;
  totalSpent: string;
};

type RenewedCustomersOpts = { renewedWithin: number | null; q: string; from?: number | null; to?: number | null; now?: number };

function renewedCustomersGrouped(visible: Visible, opts: RenewedCustomersOpts) {
  const renewals = sql<number>`cast(count(*) filter (where ${notCancelled} and ${isRenewalSql}) as int)`;
  const lastRenewedAt = sql<number>`max(${orders.createdAt}) filter (where ${notCancelled} and ${isRenewalSql})`;
  const since = opts.renewedWithin != null ? (opts.now ?? Date.now()) - opts.renewedWithin * DAY_MS : null;
  return db
    .select({
      userId: users.id,
      customerPublicId: users.publicId,
      customerName: sql<string>`coalesce(${users.name}, '')`.as("customer_name"),
      phone: users.phone,
      plans: sql<number>`cast(count(*) filter (where ${notCancelled}) as int)`.as("plans"),
      renewals: renewals.as("renewals"),
      lastRenewedAt: lastRenewedAt.as("last_renewed_at"),
    })
    .from(orders)
    .innerJoin(users, eq(orders.userId, users.id))
    .where(and(orgScope(orders.organizationId, visible), opts.q ? and(...opts.q.split(" ").map((w) => or(ilike(users.name, `%${w}%`), ilike(users.phone, `%${w}%`), ilike(users.email, `%${w}%`)))) : undefined))
    .groupBy(users.id)
    .having(and(
      sql`${renewals} > 0`,
      since != null ? sql`${lastRenewedAt} >= ${since}` : undefined,
      opts.from != null ? sql`${lastRenewedAt} >= ${opts.from}` : undefined,
      opts.to != null ? sql`${lastRenewedAt} <= ${opts.to}` : undefined,
    ))
    .as("renewed_customers");
}

async function hydrateRenewedCustomers(
  visible: Visible,
  rows: { userId: bigint; customerPublicId: string; customerName: string; phone: string | null; plans: number; renewals: number; lastRenewedAt: number }[],
): Promise<RenewedCustomerRow[]> {
  const userIds = rows.map((r) => r.userId);
  const [current, money] = await Promise.all([
    userIds.length
      ? db
          .select({ userId: orders.userId, mealSize: mealSizes.name, lastTiffin: sql<string | null>`${lastTiffinSql}` })
          .from(orders)
          .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
          .where(and(inArray(orders.userId, userIds), running, orgScope(orders.organizationId, visible)))
          .orderBy(desc(orders.startDate))
      : Promise.resolve([]),
    renewalMoney(rows.map((r) => ({ id: r.userId, userId: r.userId }))),
  ]);
  const currentBy = new Map<string, { mealSize: string; lastTiffin: string | null }>();
  for (const c of current) if (c.userId && !currentBy.has(c.userId.toString())) currentBy.set(c.userId.toString(), c);

  return rows.map(({ userId, ...r }) => {
    const cur = currentBy.get(userId.toString());
    return {
      ...r,
      lastRenewedAt: Number(r.lastRenewedAt),
      currentMealSize: cur?.mealSize ?? null,
      currentLastTiffin: cur?.lastTiffin ?? null,
      totalSpent: money.spentByUser.get(userId.toString()) ?? "0.00",
    };
  });
}

/** Every customer with at least one renewal, newest renewal first; `renewedWithin` keeps those who renewed in the last N days. */
export async function listRenewedCustomers(
  visible: Visible,
  /** `from`/`to`: epoch-ms bounds on the last renewal's order date (the date facet). */
  opts: RenewedCustomersOpts,
  page: PageRequest,
): Promise<Page<RenewedCustomerRow>> {
  if (visible !== "all" && visible.length === 0) return { items: [], page: page.page, size: page.size, total: 0 };
  const grouped = renewedCustomersGrouped(visible, opts);

  const [rows, [{ count }]] = await Promise.all([
    db.select().from(grouped).orderBy(desc(grouped.lastRenewedAt), asc(grouped.userId)).limit(page.size).offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as int)` }).from(grouped),
  ]);

  return { items: await hydrateRenewedCustomers(visible, rows), page: page.page, size: page.size, total: count };
}

export async function listRenewedCustomersForExport(visible: Visible, opts: RenewedCustomersOpts): Promise<RenewedCustomerRow[]> {
  if (visible !== "all" && visible.length === 0) return [];
  const grouped = renewedCustomersGrouped(visible, opts);
  const rows = await db.select().from(grouped).orderBy(desc(grouped.lastRenewedAt), asc(grouped.userId));
  return hydrateRenewedCustomers(visible, rows);
}

export type RenewalPlan = {
  orderPublicId: string;
  code: string;
  mealSize: string;
  trial: boolean;
  status: string;
  startDate: string;
  lastTiffin: string | null;
  total: string;
  createdAt: number;
  next: RenewalStatus;
  /** Days from this plan's last tiffin to the next plan's start; negative means booked to overlap the end. */
  gapDays: number | null;
  /** An unpaid plan's newest unpaid or rejected payment: what "Send payment reminder" reminds. */
  unpaidPaymentPublicId: string | null;
  track: TrackRow;
  activities: TrackActivity[];
};

export type CustomerRenewal = {
  customer: { publicId: string; name: string; phone: string | null; email: string | null };
  plans: RenewalPlan[];
  reminders: RenewalReminder[];
  emailBlock: EmailBlock | null;
  walletCoins: number;
  totalSpent: string;
};

/** Everything about one customer's renewals, limited to plans in the staff member's organizations; null when none are visible. */
export async function getCustomerRenewal(visible: Visible, customerPublicId: string): Promise<CustomerRenewal | null> {
  if (visible !== "all" && visible.length === 0) return null;
  const [user] = await db
    .select({ id: users.id, publicId: users.publicId, name: users.name, phone: users.phone, email: users.email })
    .from(users)
    .where(eq(users.publicId, customerPublicId))
    .limit(1);
  if (!user) return null;

  const planRows = await db
    .select({
      id: orders.id,
      orderPublicId: orders.publicId,
      code: orders.deploymentId,
      mealSize: mealSizes.name,
      trialLength: orders.trialLength,
      status: orders.status,
      startDate: orders.startDate,
      total: orders.total,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
    .where(and(eq(orders.userId, user.id), notCancelled, orgScope(orders.organizationId, visible)))
    .orderBy(asc(orders.startDate), asc(orders.id));
  if (planRows.length === 0) return null;
  // Last tiffin and where each plan's renewal stands, from the plan facts (every later plan counts here, trials too).
  const planFacts = await loadPlanFacts(planRows.map((r) => r.orderPublicId));
  const facts = new Map(planFacts.map((f) => [f.orderPublicId, f]));
  const rows = planRows.map((r) => {
    const f = facts.get(r.orderPublicId);
    return { ...r, lastTiffin: f?.last ?? null, next: f?.renewalAny ?? ("none" as const) };
  });

  const pendingIds = rows.filter((r) => r.status === "pending").map((r) => r.id);
  const unpaid = new Map<string, string>();
  if (pendingIds.length) {
    const pays = await db
      .select({ orderId: payments.orderId, publicId: payments.publicId })
      .from(payments)
      .where(and(inArray(payments.orderId, pendingIds), planPaymentSql, paymentStatusIn(UNPAID)))
      .orderBy(desc(payments.createdAt));
    for (const p of pays) if (!unpaid.has(p.orderId.toString())) unpaid.set(p.orderId.toString(), p.publicId);
  }

  const orderPublicIds = rows.map((r) => r.orderPublicId);
  const [tracks, activities] = await Promise.all([getTrackRows(orderPublicIds, planFacts), listTrackActivities(orderPublicIds)]);
  const plans = rows.map(({ id, trialLength, ...r }, i) => {
    const after = rows[i + 1];
    const track = tracks.get(r.orderPublicId) ?? NO_TRACK;
    return {
      ...r,
      trial: trialLength != null,
      gapDays: after && r.lastTiffin ? daysBetween(r.lastTiffin, after.startDate) : null,
      unpaidPaymentPublicId: unpaid.get(id.toString()) ?? null,
      track,
      activities: withBookingEntry(r.orderPublicId, track, activities.get(r.orderPublicId) ?? []),
    };
  });

  const [reminderRows, money] = await Promise.all([
    reminderRowsFor(user.id),
    renewalMoney([{ id: rows[rows.length - 1].id, userId: user.id }]),
  ]);
  // Bounces and complaints are kept per address (all channels' "all" scope), not per message.
  const [block] = user.email
    ? await db
        .select({ reason: messageSuppression.reason, since: messageSuppression.createdAt })
        .from(messageSuppression)
        .where(and(eq(messageSuppression.address, user.email.trim().toLowerCase()), eq(messageSuppression.channel, "email"), eq(messageSuppression.scope, "all")))
        .limit(1)
    : [];
  // With email via Relay, a Relay all-stream suppression carries a reason but no date.
  const relayReason = !block && emailViaRelay() && user.email ? await relayAllStreamReason(user.email) : null;
  const emailBlock: EmailBlock | null = block
    ? { reason: /complaint/i.test(block.reason) ? "complaint" : /bounce/i.test(block.reason) ? "bounce" : "other", since: Number(block.since) }
    : relayReason
      ? { reason: relayReason === "complaint" ? "complaint" : relayReason === "bounce" ? "bounce" : "other", since: null }
      : null;
  // Key shape: renewal:<orderPublicId>:<lastTiffin>:<daysLeft | staff-<date>>:<channel>.
  // Only reminders for plans this staff member can see: another client's plans stay hidden.
  const visiblePlans = new Set(rows.map((r) => r.orderPublicId));
  const reminders = parseRenewalReminders(reminderRows, visiblePlans, emailBlock);

  return {
    customer: { publicId: user.publicId, name: user.name ?? "", phone: user.phone, email: user.email },
    plans,
    reminders,
    emailBlock,
    walletCoins: money.walletByUser.get(user.id.toString()) ?? 0,
    totalSpent: money.spentByUser.get(user.id.toString()) ?? "0.00",
  };
}

async function renewalMoney(
  rows: { id: bigint; userId: bigint | null }[],
): Promise<{
  walletByUser: Map<string, number>;
  spentByUser: Map<string, string>;
  prevTotalByOrder: Map<string, string | null>;
}> {
  const walletByUser = new Map<string, number>();
  const spentByUser = new Map<string, string>();
  const prevTotalByOrder = new Map<string, string | null>();

  const userIds = [...new Set(rows.map((r) => r.userId).filter((id): id is bigint => id != null))];
  if (userIds.length === 0) {
    for (const r of rows) prevTotalByOrder.set(r.id.toString(), null);
    return { walletByUser, spentByUser, prevTotalByOrder };
  }

  const now = Date.now();
  const [wallets, spends, history] = await Promise.all([
    db
      .select({
        userId: walletLedger.userId,
        balance: walletBalanceSql(),
      })
      .from(walletLedger)
      .where(and(inArray(walletLedger.userId, userIds), unexpired(walletLedger, now)))
      .groupBy(walletLedger.userId),
    db
      .select({
        userId: ledgerEntries.userId,
        spent: sql<string>`(${netSpendSql})::text`,
      })
      .from(ledgerEntries)
      .where(inArray(ledgerEntries.userId, userIds))
      .groupBy(ledgerEntries.userId),
    db
      .select({
        id: orders.id,
        userId: orders.userId,
        total: orders.total,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(inArray(orders.userId, userIds))
      .orderBy(asc(orders.userId), asc(orders.createdAt), asc(orders.id)),
  ]);

  for (const w of wallets) walletByUser.set(w.userId.toString(), Number(w.balance) || 0);
  for (const s of spends) spentByUser.set(s.userId.toString(), Number(s.spent).toFixed(2));

  const prevById = computePrevTotals(history);
  for (const r of rows) prevTotalByOrder.set(r.id.toString(), prevById.get(r.id.toString()) ?? null);

  return { walletByUser, spentByUser, prevTotalByOrder };
}

import { DAY_MS, daysBetween } from "@foundry/commons/util/dates";
import { pageRows } from "@foundry/commons";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { and, asc, desc, eq, like, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { LostReason } from "@/lib/inquiries/lost-reason";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { fromCents } from "@/lib/money";
import { lastTiffinSql, type RenewalStatus } from "@/lib/orders/queries.d1";
import { UNPAID } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import { hideUnpaidStatus, renewalQueueFilter, type PlanType, type RenewalQueue, type RenewalRange, type RenewalsFilter } from "@/lib/renewals/filters";
import type { TrackStatus } from "@/lib/renewals/status";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { loadPlanFacts, ownerIdOf, visibleTo, type PlanFact } from "./renewal-facts.d1";
import { getTrackRows, latestTrackActivities, listTrackActivities, type TrackActivity, type TrackRow } from "./renewal-tracking.service.d1";
import {
  computePrevTotals,
  matchAndSortPlans,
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

export type RenewalPerms = { finance: boolean; wallet?: boolean };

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
  walletCoins?: number;
  totalSpent?: string;
  prevOrderTotal: string | null;
};

export type RenewalCounts = { plans: number; renewed: number; renewedNotPaid?: number; notRenewed: number; lapsed: number };

const running = sql`${s.orders.status} in ('active', 'paused')`;

export function renewalSelect(visible: Visible) {
  const visJson = visible === "all" ? null : JSON.stringify(visible);
  const priorOrg =
    visible === "all"
      ? sql``
      : visible.length === 0
        ? sql` and 1 = 0`
        : sql` and prior.organization_id in (select value from json_each(${visJson!}))`;
  const ticketOrg =
    visible === "all"
      ? sql``
      : visible.length === 0
        ? sql` and 1 = 0`
        : sql` and t.organization_id in (select value from json_each(${visJson!}))`;
  return {
    id: s.orders.id,
    userId: s.orders.userId,
    orderPublicId: s.orders.id,
    customerPublicId: s.users.id,
    code: s.orders.deploymentId,
    customerName: s.orders.fullName,
    phone: s.users.phone,
    planName: s.plans.name,
    mealSize: s.mealSizes.name,
    lastTiffin: lastTiffinSql,
    planTotal: s.orders.total,
    trial: sql<number>`${s.orders.trialLength} is not null`,
    priorPlans: sql<number>`(select cast(count(*) as integer) from orders as prior where prior.user_id = ${s.orders.userId} and prior.id <> ${s.orders.id} and prior.trial_length is null and prior.status in ('active', 'paused', 'completed') and prior.start_date < ${s.orders.startDate}${priorOrg} and exists (select 1 from plans as pp, plans as cp where pp.id = prior.plan_id and cp.id = ${s.orders.planId} and pp.food_category = cp.food_category))`,
    holds: sql<number>`(select cast(count(*) as integer) from deliveries as d where d.order_id = ${s.orders.id} and d.status in ('skipped', 'paused'))`,
    openTickets: sql<number>`(select cast(count(*) as integer) from tickets as t where t.raised_by = ${s.orders.userId} and t.status not in ('resolved', 'closed')${ticketOrg})`,
  };
}

export async function hydrateRenewalRows(
  db: Db,
  visible: Visible,
  rows: {
    id: string;
    userId: string | null;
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
    trial: boolean | number;
    priorPlans: number;
    holds: number;
    openTickets: number;
  }[],
  perms: RenewalPerms = { finance: false, wallet: false },
): Promise<RenewalRow[]> {
  if (noVisibleOrgs(visible) || !rows.length) return [];
  const orderIds = rows.map((r) => r.orderPublicId);
  const [money, tracks, latest] = await Promise.all([
    renewalMoney(db, visible, rows.map((r) => ({ id: r.id, userId: r.userId })), perms, true),
    getTrackRows(db, visible, orderIds),
    latestTrackActivities(db, visible, orderIds),
  ]);
  const masked = hideUnpaidStatus(rows, perms.finance);
  return masked.map(({ id, userId, trial, ...r }) => {
    const track = tracks.get(r.orderPublicId);
    return {
      ...r,
      trial: Boolean(trial),
      ...(perms.wallet ? { walletCoins: userId ? (money.walletByUser.get(userId) ?? 0) : 0 } : {}),
      ...(perms.finance ? { totalSpent: userId ? (money.spentByUser.get(userId) ?? "0.00") : "0.00" } : {}),
      prevOrderTotal: money.prevTotalByOrder.get(id) ?? null,
      track: track?.status ?? null,
      trackSource: track?.source ?? null,
      lostReason: track?.lostReason ?? null,
      nextFollowUpAt: track?.nextFollowUpAt ?? null,
      laterBookedAt: track?.laterBookedAt ?? null,
      lastActivity: latest.get(r.orderPublicId) ?? null,
    };
  });
}

async function scopedFacts(db: Db, visible: Visible, owner: string | null | undefined) {
  const [facts, ownerId] = await Promise.all([
    loadPlanFacts(db),
    owner && owner !== UNASSIGNED_OWNER ? ownerIdOf(db, owner) : Promise.resolve(null),
  ]);
  return { facts: facts.filter(visibleTo(visible)), ownerId };
}

async function renewalRowsFor(
  db: Db,
  visible: Visible,
  picked: readonly PlanFact[],
  perms: RenewalPerms,
): Promise<RenewalRow[]> {
  if (noVisibleOrgs(visible) || !picked.length) return [];
  const idsJson = JSON.stringify(picked.map((p) => p.id));
  const found = await db
    .select(renewalSelect(visible))
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(sql`${s.orders.id} in (select value from json_each(${idsJson}))`, orgScope(s.orders.organizationId, visible)));
  const byId = new Map(found.map((r) => [r.id, r]));
  return hydrateRenewalRows(
    db,
    visible,
    picked.flatMap((p) => {
      const row = byId.get(p.id);
      return row ? [{ ...row, status: p.renewal }] : [];
    }),
    perms,
  );
}

async function matchingPlans(
  db: Db,
  visible: Visible,
  f: RenewalsFilter,
  today: string,
  range: RenewalRange,
  day: DayBounds,
  perms: RenewalPerms,
): Promise<PlanFact[]> {
  const { facts, ownerId } = await scopedFacts(db, visible, f.owner);
  const unpaidHidden = !perms.finance && (f.status === "unpaid" || f.status === "booked_unpaid");
  const effectiveFilter = unpaidHidden ? { ...f, status: null } : f;
  return matchAndSortPlans(facts, effectiveFilter, today, range, day, ownerId);
}

/** Plans that ran (running or finished) in the top date range, narrowed by the optional Ending / Ended windows, Status and search. */
export async function listRenewals(
  db: Db,
  visible: Visible,
  f: RenewalsFilter,
  today: string,
  page: PageRequest,
  range: RenewalRange,
  day: DayBounds,
  perms: RenewalPerms = { finance: false, wallet: false },
): Promise<Page<RenewalRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const one = pageRows(await matchingPlans(db, visible, f, today, range, day, perms), page);
  return { ...one, items: await renewalRowsFor(db, visible, one.items, perms) };
}

export async function listRenewalsForExport(
  db: Db,
  visible: Visible,
  f: RenewalsFilter,
  today: string,
  range: RenewalRange,
  day: DayBounds,
  perms: RenewalPerms = { finance: false, wallet: false },
): Promise<RenewalRow[]> {
  if (noVisibleOrgs(visible)) return [];
  return renewalRowsFor(db, visible, await matchingPlans(db, visible, f, today, range, day, perms), perms);
}

export async function countRenewals(
  db: Db,
  visible: Visible,
  type: PlanType | null,
  today: string,
  range: RenewalRange,
  perms: { finance: boolean } = { finance: false },
): Promise<RenewalCounts> {
  if (noVisibleOrgs(visible)) {
    return { plans: 0, renewed: 0, ...(perms.finance ? { renewedNotPaid: 0 } : {}), notRenewed: 0, lapsed: 0 };
  }
  const c = summarizeRenewalCounts((await scopedFacts(db, visible, null)).facts, type, today, range);
  if (perms.finance) return c;
  const { renewedNotPaid: _omit, ...rest } = c;
  return rest;
}

/** The Inquiries Renewals queues: the follow-up lists ignore the top range (as listRenewals does), Open and Closed use it. */
export async function countTrackQueues(
  db: Db,
  visible: Visible,
  filter: RenewalsFilter,
  today: string,
  range: RenewalRange,
  day: DayBounds,
): Promise<TrackQueueCounts> {
  if (noVisibleOrgs(visible)) return { renew: 0, due: 0, overdue: 0, upcoming: 0, open: 0, closed: 0 };
  const base = { ...filter, type: null, ending: null, ended: null, status: null, renewed: null };
  const { facts, ownerId } = await scopedFacts(db, visible, filter.owner);
  const count = (queue: RenewalQueue) =>
    matchAndSortPlans(facts, { ...base, ...renewalQueueFilter(queue) }, today, range, day, ownerId).length;
  return {
    renew: count("renew"),
    due: count("due"),
    overdue: count("overdue"),
    upcoming: count("upcoming"),
    open: count("open"),
    closed: count("closed"),
  };
}

function isRenewalSql(visible: Visible) {
  const priorOrg =
    visible === "all"
      ? sql``
      : visible.length === 0
        ? sql` and 1 = 0`
        : sql` and prior.organization_id in (select value from json_each(${JSON.stringify(visible)}))`;
  return sql`exists (select 1 from orders as prior where prior.user_id = ${s.orders.userId} and prior.id <> ${s.orders.id} and prior.status in ('active', 'paused', 'completed') and prior.start_date < ${s.orders.startDate}${priorOrg} and (select food_category from plans where ${s.plans.id} = prior.plan_id) = (select food_category from plans where ${s.plans.id} = ${s.orders.planId}) and coalesce((select max(pd.delivery_date) from deliveries as pd where pd.order_id = prior.id and pd.status <> 'cancelled'), '9999-12-31') <= coalesce(${lastTiffinSql}, '9999-12-31'))`;
}

const notCancelled = sql`${s.orders.status} <> 'cancelled'`;

export type RenewedCustomerRow = {
  customerPublicId: string;
  customerName: string;
  phone: string | null;
  plans: number;
  renewals: number;
  lastRenewedAt: number;
  currentMealSize: string | null;
  currentLastTiffin: string | null;
  totalSpent?: string;
};

type RenewedCustomersOpts = { renewedWithin: number | null; q: string; from?: number | null; to?: number | null; now?: number };

function renewedCustomersGrouped(db: Db, visible: Visible, opts: RenewedCustomersOpts) {
  const renewalPred = isRenewalSql(visible);
  const renewals = sql<number>`cast(coalesce(sum(case when ${notCancelled} and ${renewalPred} then 1 else 0 end), 0) as integer)`;
  const lastRenewedAt = sql<number>`max(case when ${notCancelled} and ${renewalPred} then ${s.orders.createdAt} end)`;
  const since = opts.renewedWithin != null ? (opts.now ?? Date.now()) - opts.renewedWithin * DAY_MS : null;
  const words = opts.q.trim().split(/\s+/).filter(Boolean);
  const searchWhere = words.length
    ? and(
        ...words.map((w) => {
          const pat = `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          return sql`(lower(${s.users.name}) like lower(${pat}) escape '\\' or lower(${s.users.phone}) like lower(${pat}) escape '\\' or lower(${s.users.email}) like lower(${pat}) escape '\\')`;
        }),
      )
    : undefined;
  return db
    .select({
      userId: s.users.id,
      customerPublicId: s.users.id,
      customerName: sql<string>`coalesce(${s.users.name}, '')`.as("customer_name"),
      phone: s.users.phone,
      plans: sql<number>`cast(coalesce(sum(case when ${notCancelled} then 1 else 0 end), 0) as integer)`.as("plans"),
      renewals: renewals.as("renewals"),
      lastRenewedAt: lastRenewedAt.as("last_renewed_at"),
    })
    .from(s.orders)
    .innerJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(orgScope(s.orders.organizationId, visible), searchWhere))
    .groupBy(s.users.id)
    .having(
      and(
        sql`${renewals} > 0`,
        since != null ? sql`${lastRenewedAt} >= ${since}` : undefined,
        opts.from != null ? sql`${lastRenewedAt} >= ${opts.from}` : undefined,
        opts.to != null ? sql`${lastRenewedAt} <= ${opts.to}` : undefined,
      ),
    )
    .as("renewed_customers");
}

async function hydrateRenewedCustomers(
  db: Db,
  visible: Visible,
  rows: { userId: string; customerPublicId: string; customerName: string; phone: string | null; plans: number; renewals: number; lastRenewedAt: number }[],
  perms: { finance: boolean },
): Promise<RenewedCustomerRow[]> {
  if (noVisibleOrgs(visible) || !rows.length) return [];
  const userIds = rows.map((r) => r.userId);
  const userIdsJson = JSON.stringify(userIds);
  const [current, money] = await Promise.all([
    db
      .select({ userId: s.orders.userId, mealSize: s.mealSizes.name, lastTiffin: lastTiffinSql })
      .from(s.orders)
      .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
      .where(and(sql`${s.orders.userId} in (select value from json_each(${userIdsJson}))`, running, orgScope(s.orders.organizationId, visible)))
      .orderBy(desc(s.orders.startDate), desc(s.orders.createdAt), desc(sql`${s.orders}.rowid`)),
    renewalMoney(db, visible, rows.map((r) => ({ id: r.userId, userId: r.userId })), { finance: perms.finance, wallet: false }, false),
  ]);
  const currentBy = new Map<string, { mealSize: string; lastTiffin: string | null }>();
  for (const c of current) if (c.userId && !currentBy.has(c.userId)) currentBy.set(c.userId, c);

  return rows.map(({ userId, ...r }) => {
    const cur = currentBy.get(userId);
    return {
      ...r,
      plans: Number(r.plans),
      renewals: Number(r.renewals),
      lastRenewedAt: Number(r.lastRenewedAt),
      currentMealSize: cur?.mealSize ?? null,
      currentLastTiffin: cur?.lastTiffin ?? null,
      ...(perms.finance ? { totalSpent: money.spentByUser.get(userId) ?? "0.00" } : {}),
    };
  });
}

/** Every customer with at least one renewal, newest renewal first; `renewedWithin` keeps those who renewed in the last N days. */
export async function listRenewedCustomers(
  db: Db,
  visible: Visible,
  opts: RenewedCustomersOpts,
  page: PageRequest,
  perms: { finance: boolean } = { finance: false },
): Promise<Page<RenewedCustomerRow>> {
  if (noVisibleOrgs(visible)) return { items: [], page: page.page, size: page.size, total: 0 };
  const grouped = renewedCustomersGrouped(db, visible, opts);

  const [rows, [t]] = await Promise.all([
    db.select().from(grouped).orderBy(desc(grouped.lastRenewedAt), asc(grouped.userId)).limit(page.size).offset(pageOffset(page.page, page.size)),
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(grouped),
  ]);

  return { items: await hydrateRenewedCustomers(db, visible, rows, perms), page: page.page, size: page.size, total: Number(t?.count ?? 0) };
}

export async function listRenewedCustomersForExport(
  db: Db,
  visible: Visible,
  opts: RenewedCustomersOpts,
  perms: { finance: boolean } = { finance: false },
): Promise<RenewedCustomerRow[]> {
  if (noVisibleOrgs(visible)) return [];
  const grouped = renewedCustomersGrouped(db, visible, opts);
  const rows = await db.select().from(grouped).orderBy(desc(grouped.lastRenewedAt), asc(grouped.userId));
  return hydrateRenewedCustomers(db, visible, rows, perms);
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
  /** An unpaid plan's newest unpaid or rejected payment: what "Send payment reminder" reminds. Omitted unless finance: true. */
  unpaidPaymentPublicId?: string | null;
  track: TrackRow;
  activities: TrackActivity[];
};

export type CustomerRenewal = {
  customer: { publicId: string; name: string; phone: string | null; email: string | null };
  plans: RenewalPlan[];
  reminders: RenewalReminder[];
  emailBlock: EmailBlock | null;
  walletCoins?: number;
  totalSpent?: string;
};

export type CustomerRenewalEffects = {
  /** Optional Relay delivery state overlay (lib/relay/delivery-state is not ported to D1). */
  deliveryState?: (keys: string[]) => Promise<Map<string, { status: string; deliveredAt: number | null; error: string | null }>>;
  /** Optional Relay suppression lookup (D1 has no message_suppression table). */
  emailSuppressionReason?: (email: string) => Promise<"bounce" | "complaint" | "other" | null>;
};

// D1 sends all email through relay_outbox (no notification_outbox table exists on D1).
async function reminderRowsFor(
  db: Db,
  userId: string,
  deliveryState?: CustomerRenewalEffects["deliveryState"],
) {
  const local = await db
    .select({ key: s.relayOutbox.idempotencyKey, sentAt: s.relayOutbox.createdAt, status: s.relayOutbox.status, error: s.relayOutbox.lastError })
    .from(s.relayOutbox)
    .where(and(eq(s.relayOutbox.recipientId, userId), like(s.relayOutbox.idempotencyKey, "renewal:%")))
    .orderBy(desc(s.relayOutbox.createdAt), desc(sql`${s.relayOutbox}.rowid`))
    .limit(50);
  const state = deliveryState && local.length ? await deliveryState(local.map((r) => r.key)) : undefined;
  return local.map((r) => {
    const overlay = state?.get(r.key);
    const raw = overlay?.status ?? r.status;
    const error = overlay?.error ?? r.error;
    return {
      sentAt: r.sentAt,
      status: raw,
      key: r.key,
      deliveredAt: overlay?.deliveredAt ?? null,
      error: raw === "skipped" ? `skipped: ${error ?? ""}` : error,
    };
  });
}

/** Everything about one customer's renewals, limited to plans in the staff member's organizations; null when none are visible. */
export async function getCustomerRenewal(
  db: Db,
  visible: Visible,
  customerPublicId: string,
  perms: RenewalPerms = { finance: false, wallet: false },
  fx: CustomerRenewalEffects = {},
): Promise<CustomerRenewal | null> {
  if (noVisibleOrgs(visible)) return null;
  const [user] = await db
    .select({ id: s.users.id, publicId: s.users.id, name: s.users.name, phone: s.users.phone, email: s.users.email })
    .from(s.users)
    .where(eq(s.users.id, customerPublicId))
    .limit(1);
  if (!user) return null;

  const planRows = await db
    .select({
      id: s.orders.id,
      orderPublicId: s.orders.id,
      code: s.orders.deploymentId,
      mealSize: s.mealSizes.name,
      trialLength: s.orders.trialLength,
      status: s.orders.status,
      startDate: s.orders.startDate,
      total: s.orders.total,
      createdAt: s.orders.createdAt,
    })
    .from(s.orders)
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .where(and(eq(s.orders.userId, user.id), notCancelled, orgScope(s.orders.organizationId, visible)))
    .orderBy(asc(s.orders.startDate), asc(s.orders.id));
  if (planRows.length === 0) return null;

  const planFacts = await loadPlanFacts(db, planRows.map((r) => r.orderPublicId));
  const facts = new Map(planFacts.map((f) => [f.orderPublicId, f]));
  const rows = planRows.map((r) => {
    const f = facts.get(r.orderPublicId);
    return { ...r, lastTiffin: f?.last ?? null, next: f?.renewalAny ?? ("none" as const) };
  });

  const pendingIds = perms.finance ? rows.filter((r) => r.status === "pending").map((r) => r.id) : [];
  const unpaid = new Map<string, string>();
  if (pendingIds.length) {
    const pendingJson = JSON.stringify(pendingIds);
    const pays = await db
      .select({ orderId: s.payments.orderId, publicId: s.payments.id })
      .from(s.payments)
      .where(and(sql`${s.payments.orderId} in (select value from json_each(${pendingJson}))`, planPaymentSql, paymentStatusIn(UNPAID)))
      .orderBy(desc(s.payments.createdAt), desc(sql`${s.payments}.rowid`));
    for (const p of pays) if (!unpaid.has(p.orderId)) unpaid.set(p.orderId, p.publicId);
  }

  const orderPublicIds = rows.map((r) => r.orderPublicId);
  const [tracks, activities] = await Promise.all([
    getTrackRows(db, visible, orderPublicIds, planFacts),
    listTrackActivities(db, visible, orderPublicIds),
  ]);
  const plans: RenewalPlan[] = rows.map(({ id, trialLength, next, ...r }, i) => {
    const after = rows[i + 1];
    const track = tracks.get(r.orderPublicId) ?? NO_TRACK;
    return {
      ...r,
      next: !perms.finance && next === "unpaid" ? "renewed" : next,
      trial: trialLength != null,
      gapDays: after && r.lastTiffin ? daysBetween(r.lastTiffin, after.startDate) : null,
      ...(perms.finance ? { unpaidPaymentPublicId: unpaid.get(id) ?? null } : {}),
      track,
      activities: withBookingEntry(r.orderPublicId, track, activities.get(r.orderPublicId) ?? []),
    };
  });

  const [reminderRows, money, relayReason] = await Promise.all([
    reminderRowsFor(db, user.id, fx.deliveryState),
    renewalMoney(db, visible, [{ id: rows[rows.length - 1]!.id, userId: user.id }], perms, false),
    fx.emailSuppressionReason && user.email ? fx.emailSuppressionReason(user.email) : Promise.resolve(null),
  ]);
  const emailBlock: EmailBlock | null = relayReason ? { reason: relayReason, since: null } : null;

  const visiblePlans = new Set(rows.map((r) => r.orderPublicId));
  const reminders = parseRenewalReminders(reminderRows, visiblePlans, emailBlock);

  return {
    customer: { publicId: user.publicId, name: user.name ?? "", phone: user.phone, email: user.email },
    plans,
    reminders,
    emailBlock,
    ...(perms.wallet ? { walletCoins: money.walletByUser.get(user.id) ?? 0 } : {}),
    ...(perms.finance ? { totalSpent: money.spentByUser.get(user.id) ?? "0.00" } : {}),
  };
}

async function renewalMoney(
  db: Db,
  visible: Visible,
  rows: { id: string; userId: string | null }[],
  perms: RenewalPerms,
  includeHistory: boolean,
): Promise<{
  walletByUser: Map<string, number>;
  spentByUser: Map<string, string>;
  prevTotalByOrder: Map<string, string | null>;
}> {
  const walletByUser = new Map<string, number>();
  const spentByUser = new Map<string, string>();
  const prevTotalByOrder = new Map<string, string | null>();
  if (noVisibleOrgs(visible)) {
    for (const r of rows) prevTotalByOrder.set(r.id, null);
    return { walletByUser, spentByUser, prevTotalByOrder };
  }

  const userIds = [...new Set(rows.map((r) => r.userId).filter((id): id is string => id != null))];
  if (userIds.length === 0) {
    for (const r of rows) prevTotalByOrder.set(r.id, null);
    return { walletByUser, spentByUser, prevTotalByOrder };
  }

  const now = Date.now();
  const userIdsJson = JSON.stringify(userIds);
  const visJson = visible === "all" ? null : JSON.stringify(visible);
  const ledgerOrgScope =
    visible === "all"
      ? sql`1 = 1`
      : sql`(l.organization_id in (select value from json_each(${visJson!})) or exists (select 1 from orders o where o.id = l.order_id and o.organization_id in (select value from json_each(${visJson!}))))`;

  const [wallets, spends, history] = await Promise.all([
    perms.wallet
      ? db.all<{ user_id: string; bal: number }>(sql`
          select w.user_id as user_id, cast(coalesce(sum(case when w.direction = 'credit' then w.coins else -w.coins end), 0) as integer) as bal
          from wallet_ledger w
          where w.user_id in (select value from json_each(${userIdsJson}))
            and (w.reserved_until is null or w.reserved_until > ${now})
            and ${customerVisible(sql`w.user_id`, visible)}
          group by w.user_id`)
      : Promise.resolve([]),
    perms.finance
      ? db.all<{ user_id: string; cents: number }>(sql`
          select l.user_id as user_id,
            coalesce(sum(case when l.type = 'payment' then l.amount else 0 end), 0) - coalesce(sum(case when l.type = 'refund' then l.amount else 0 end), 0) as cents
          from ledger_entries l
          where l.user_id in (select value from json_each(${userIdsJson}))
            and ${ledgerOrgScope}
          group by l.user_id`)
      : Promise.resolve([]),
    includeHistory
      ? db
          .select({ id: s.orders.id, userId: s.orders.userId, total: s.orders.total, createdAt: s.orders.createdAt })
          .from(s.orders)
          .where(and(sql`${s.orders.userId} in (select value from json_each(${userIdsJson}))`, orgScope(s.orders.organizationId, visible)))
          .orderBy(asc(s.orders.userId), asc(s.orders.createdAt), asc(s.orders.id))
      : Promise.resolve([]),
  ]);

  for (const w of wallets) walletByUser.set(w.user_id, Number(w.bal) || 0);
  for (const sp of spends) spentByUser.set(sp.user_id, fromCents(Number(sp.cents)));

  if (includeHistory) {
    const prevById = computePrevTotals(history);
    for (const r of rows) prevTotalByOrder.set(r.id, prevById.get(r.id) ?? null);
  }
  return { walletByUser, spentByUser, prevTotalByOrder };
}

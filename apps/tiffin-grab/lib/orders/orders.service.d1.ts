// D1 sibling of orders.service.ts: the order lifecycle (activate, start a migrated plan, move the start date, change eating days, cancel)
// and the readers around it. Every PG transaction is ONE guarded batch on the calendar core, under the order lock and (anything that
// occupies days) the customer's plan-start lease, the same one startPaidStripeOrder and create-order take.
//
// Not ported here: listOrdersPage (its filter is a Condition -> Postgres SQL translation, ordersListWhere), the generic entity update and
// reassign (staff/reassign is Postgres-bound). activate's card path and its awards ride after the commit like startPaidStripeOrder's: each
// step is idempotent and the repair sweep finds an active order with no rows.
import { NotFoundError, ValidationError } from "@foundry/commons";
import { addDaysIso, daysBetween, utcIso } from "@foundry/commons/util/dates";
import { and, asc, desc, eq, gt, inArray, like, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PaymentProof } from "@/db/d1/schema/orders";
import type { AddonRequest } from "@/db/schema/orders.types";
import { appToday, assertFirstDeliveryOpen, frequencyStartDays, startWindow, validateStartDate } from "@/lib/dates/start-date";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { orderToday } from "@/lib/dates/order-today";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { appTodayIso } from "@/lib/dates/today";
import { Calendar, type DeliveryRow, type OrderRow } from "@/lib/deliveries/calendar/calendar";
import type { CalendarDeps, SyncedStop } from "@/lib/deliveries/calendar/deps";
import { applyHolidays, pauseRows } from "@/lib/deliveries/calendar/holiday-apply";
import { stageDeliveries } from "@/lib/deliveries/calendar/materialize";
import { dropVoidRows } from "@/lib/deliveries/calendar/moves";
import { eatingDaysError, orderDeliveryDays, planDaysError, planDeliveryDays, planWeek, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { checkoutHolidayDates } from "@/lib/deliveries/holidays.service.d1";
import { guard, chunks } from "@/lib/menu/batch.d1";
import { withoutPaymentActivity } from "@/lib/order-activity/log-facets";
import { assertStartable, earliestNewPlanStart } from "@/lib/orders/order-window.d1";
import { cancelOrderD1 } from "@/lib/orders/cancel-order.d1";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { buildBoundedDeliveryRows, tripsFor } from "@/lib/orders/bounded-deliveries";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { startPaidStripeOrder, type StartDeps } from "@/lib/orders/start-paid-order.d1";
import { ONGOING, RUNNING, inOrderStatuses } from "@/lib/orders/status";
import { isWordpressImport, WP_PREFIX } from "@/lib/orders/wordpress-import";
import { inStatuses, PAID } from "@/lib/payments/status";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";
import { cutoffAtFor, type WeeklyCutoff } from "@/lib/settings/cutoff-hour";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { assertTrialStart, earliestTrialIso } from "@/lib/trial/schedule";

export const START_PAST_CUTOFF = "This plan has started: its first delivery is past the cutoff";
export const START_PUSHED_TO_OPTIMO = "Deliveries are already pushed to OptimoRoute, so the start can't move";

export type CustomerStartChange = { startDate: string; minDate: string; allowedDays: string[]; closedDates: string[]; blockedReason: string | null };

/** The signed-in staff member, resolved by the caller. There is no way to act without the organizations they may see. */
export type StaffActor = { userId: string; visible: Visible };

export type AppSnapshot = { timezone: string; cutoffHour?: number; weeklyCutoffs?: Readonly<Record<string, WeeklyCutoff>>; minTiffinsPerWeek: number; maxTiffinsPerWeek: number };

/** What the PG service read from settings and called outside the database. */
export type OrdersOutside = {
  deps: CalendarDeps;
  app(): Promise<AppSnapshot>;
  /** Card-paid orders the payment could not start. */
  start: StartDeps;
  /** Referral and coin awards with the app's config applied; both idempotent. `paid` is the status that shows the plan was paid, or null. */
  award(db: Db, order: OrderRow, paid: string | null): Promise<void>;
  now?: number;
};

const nowOf = (o: OrdersOutside) => o.now ?? Date.now();
const guardOp = (cond: string, params: unknown[]) => ({ toSQL: () => guard(cond, params) as { sql: string; params: unknown[] } });
const notFound = () => new NotFoundError("Order not found");

/** Fails closed: an order outside `visible` reads exactly like a missing one. */
async function visibleOrder(db: Db, orderId: string, visible: Visible): Promise<OrderRow> {
  if (noVisibleOrgs(visible)) throw notFound();
  const [row] = await db.select().from(s.orders).where(and(eq(s.orders.id, orderId), orgScope(s.orders.organizationId, visible))).limit(1);
  if (!row) throw notFound();
  return row;
}

export async function assertOrderVisible(db: Db, orderId: string, visible: Visible): Promise<void> {
  await visibleOrder(db, orderId, visible);
}

// Actions that take a delivery or payment id resolve the order from that row, never from an order id the client sent alongside it.
export async function assertDeliveryVisible(db: Db, deliveryId: string, visible: Visible): Promise<void> {
  const [row] = await db.select({ orderId: s.deliveries.orderId }).from(s.deliveries).where(eq(s.deliveries.id, deliveryId)).limit(1);
  if (!row) throw notFound();
  await assertOrderVisible(db, row.orderId, visible);
}

export async function assertPaymentVisible(db: Db, paymentId: string, visible: Visible): Promise<void> {
  const [row] = await db.select({ orderId: s.payments.orderId }).from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
  if (!row) throw notFound();
  await assertOrderVisible(db, row.orderId, visible);
}

export type ProofView = (proof: unknown, keys: string[]) => Promise<{ thumbUrl: string | null; href: string | null } | null>;

/** `proofView` is injected (storage is not the database's). Out-of-scope orders fail exactly like nonexistent ones. */
export async function readOrder(db: Db, orderId: string, visible: Visible, proofView?: ProofView) {
  if (noVisibleOrgs(visible)) throw notFound();
  const [row] = await db.select({
    order: s.orders, planName: s.plans.name, planKey: s.plans.key, frequencyKey: s.deliveryFrequencies.key, frequencyName: s.deliveryFrequencies.name,
    frequencyWeekdays: s.deliveryFrequencies.weekdays, mealSizeName: s.mealSizes.name,
  }).from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .where(and(eq(s.orders.id, orderId), orgScope(s.orders.organizationId, visible))).limit(1);
  if (!row) throw notFound();
  const addons = await db.select({ key: s.orderAddons.addonKey, name: s.orderAddons.addonName, category: s.orderAddons.category, qty: s.orderAddons.qty, pricePerTiffin: s.orderAddons.pricePerTiffin })
    .from(s.orderAddons).where(eq(s.orderAddons.orderId, orderId)).orderBy(asc(s.orderAddons.createdAt), sql`rowid`);
  const pays = await db.select({
    publicId: s.payments.id, amount: s.payments.amount, status: s.payments.status, method: s.payments.method, reference: s.payments.reference, proof: s.payments.proof,
    claimedAt: s.payments.claimedAt, capturedAt: s.payments.capturedAt, createdAt: s.payments.createdAt, note: s.payments.note, cardBrand: s.payments.cardBrand, cardLast4: s.payments.cardLast4,
    surchargeAmount: s.payments.surchargeAmount, taxSource: s.payments.taxSource, providerRef: s.payments.providerRef, providerCheckedAt: s.payments.providerCheckedAt,
    expiresAt: s.payments.expiresAt, addonRequest: s.payments.addonRequest,
  }).from(s.payments).where(eq(s.payments.orderId, orderId));
  const payments = await Promise.all(pays.map(async (p) => {
    const view = proofView ? await proofView(p.proof ?? null, [`payments/${p.publicId}`, `payments/${row.order.id}`]) : null;
    return { ...p, proof: p.proof ?? null, proofThumbUrl: view?.thumbUrl ?? null, proofHref: view?.href ?? null };
  }));
  return { ...row.order, addons, planName: row.planName, planKey: row.planKey, frequencyKey: row.frequencyKey, frequencyName: row.frequencyName, frequencyWeekdays: row.frequencyWeekdays, mealSizeName: row.mealSizeName, payments };
}

export async function listOrderActivities(db: Db, orderId: string, visible: Visible, { finance }: { finance: boolean }) {
  await assertOrderVisible(db, orderId, visible);
  const rows = await db.select({
    publicId: s.orderActivities.id, type: s.orderActivities.type, note: s.orderActivities.note, fromStatus: s.orderActivities.fromStatus, toStatus: s.orderActivities.toStatus,
    deliveryId: s.orderActivities.deliveryId, createdAt: s.orderActivities.createdAt, createdBy: s.orderActivities.createdBy,
    actorName: s.users.name, actorEmail: s.users.email, actorRole: s.users.role, source: s.orderActivities.source,
  }).from(s.orderActivities).leftJoin(s.users, eq(s.orderActivities.createdBy, s.users.id))
    .where(eq(s.orderActivities.orderId, orderId)).orderBy(desc(s.orderActivities.createdAt), sql`${s.orderActivities}.rowid desc`);
  return withoutPaymentActivity(rows, finance);
}

/**
 * One customer's activity. `customerId` is the signed-in user's id for the customer's own view (pass "all": there is no staff scope to apply),
 * or the customer a staff member opened, with the organizations they may see: orders of other clients are never listed.
 */
export async function listCustomerOrderActivities(db: Db, customerId: string, { finance }: { finance: boolean }, visible: Visible) {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.select({
    publicId: s.orderActivities.id, type: s.orderActivities.type, note: s.orderActivities.note, fromStatus: s.orderActivities.fromStatus, toStatus: s.orderActivities.toStatus,
    createdAt: s.orderActivities.createdAt, createdBy: s.orderActivities.createdBy, actorName: s.users.name, actorEmail: s.users.email, actorRole: s.users.role,
    orderPublicId: s.orders.id, deploymentId: s.orders.deploymentId, source: s.orderActivities.source,
  }).from(s.orderActivities).innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId)).leftJoin(s.users, eq(s.orderActivities.createdBy, s.users.id))
    .where(and(eq(s.orders.userId, customerId), orgScope(s.orders.organizationId, visible))).orderBy(desc(s.orderActivities.createdAt), sql`${s.orderActivities}.rowid desc`);
  return withoutPaymentActivity(rows, finance);
}

export async function countMigratedWaiting(db: Db, visible: Visible): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(s.orders).where(and(eq(s.orders.status, "pending"), like(s.orders.deploymentId, `${WP_PREFIX}%`), orgScope(s.orders.organizationId, visible)));
  return row?.n ?? 0;
}

async function foodCategoryOf(db: Db, planId: string): Promise<string> {
  const [plan] = await db.select({ foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, planId)).limit(1);
  if (!plan) throw new ValidationError("Plan not found");
  return plan.foodCategory;
}

const PLAN_START_LOCK_MS = 60_000;

/** The per-customer, per-category lease every path that occupies plan days takes, so two of them never both pass the overlap read. Outside the order lock. */
async function withPlanStart<T>(userId: string | null, category: string, fn: () => Promise<T>): Promise<T> {
  if (userId == null) return fn();
  const key = `plan-start:${userId}:${category}`;
  const holder = crypto.randomUUID();
  let got = false;
  for (let i = 0; i < 20 && !(got = await acquireLease(key, holder, PLAN_START_LOCK_MS)); i++) await new Promise((r) => setTimeout(r, 100));
  if (!got) throw new ValidationError("This customer's plan is being changed right now. Try again in a moment.");
  try {
    return await fn();
  } finally {
    await releaseLease(key, holder).catch(() => {});
  }
}

const paidOf = async (out: OrdersOutside, order: OrderRow) => (await out.deps.paymentStatuses(order)).find((st) => inStatuses(PAID, st)) ?? null;

async function award(db: Db, out: OrdersOutside, orderId: string): Promise<void> {
  const [fresh] = await db.select().from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (fresh) await out.award(db, fresh, await paidOf(out, fresh));
}

/**
 * Staff start a waitlisted plan (it skipped the overlap guard at checkout: it runs now), or a card-paid pending order the payment could
 * not start. The waitlisted flip, its deliveries (picks and holiday closures included) and the activity are ONE guarded batch.
 */
export async function activateOrder(db: Db, out: OrdersOutside, actor: StaffActor, orderId: string): Promise<void> {
  const order = await visibleOrder(db, orderId, actor.visible);
  if (order.status === "pending" && order.userId != null && !isWordpressImport(order)) {
    const [pay] = await db.select({ id: s.payments.id }).from(s.payments).where(and(eq(s.payments.orderId, order.id), eq(s.payments.method, "stripe"), eq(s.payments.status, "paid"))).limit(1);
    if (pay) {
      const r = await startPaidStripeOrder(db, order, actor.userId, out.start);
      if (!r.started) throw new ValidationError(r.reason ?? "Could not start this order");
      await award(db, out, order.id);
      return;
    }
  }
  if (order.status !== "waitlisted") throw new ValidationError(`Cannot activate an order that is ${order.status}`);
  const category = await foodCategoryOf(db, order.planId);
  await withPlanStart(order.userId, category, () => withOrderLock(order.id, async (still) => {
    const cal = await Calendar.load(db, order.id, nowOf(out));
    if (!cal) throw notFound();
    if (cal.order.status !== "waitlisted") throw new ValidationError(`Cannot activate an order that is ${cal.order.status}`);
    await assertStartable(db, { userId: order.userId, foodCategory: category, organizationId: order.organizationId, startDate: order.startDate, durationWeeks: order.durationWeeks, excludeOrderId: order.id, holiday: false });
    cal.also(guardOp("EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'waitlisted')", [order.id]));
    cal.also(db.update(s.orders).set({ status: "active", updatedBy: actor.userId, updatedAt: cal.now }).where(eq(s.orders.id, order.id)));
    cal.also(db.insert(s.orderActivities).values({ orderId: order.id, type: "activated", fromStatus: order.status, toStatus: "active", createdBy: actor.userId, organizationId: order.organizationId } as never));
    await stageDeliveries(cal, out.deps);
    cal.order.status = "active";
    await applyHolidays(cal, out.deps, actor.userId);
    await cal.commit(still);
  }));
  await award(db, out, order.id);
}

/**
 * A plan migrated from WordPress waits as `pending` with its prepaid balance and no deliveries. Staff start it on the day the customer
 * leaves WordPress: the balance is scheduled from that date, bounded to the exact count. No payment or coin award: it was paid there.
 */
export async function startMigrated(db: Db, out: OrdersOutside, actor: StaffActor, orderId: string, startDate: string): Promise<void> {
  const app = await out.app();
  if (parseIsoDate(startDate) == null || startDate < appTodayIso(app.timezone, nowOf(out))) throw new ValidationError("Pick today or a later date");
  const found = await visibleOrder(db, orderId, actor.visible);
  const category = await foodCategoryOf(db, found.planId);
  await withPlanStart(found.userId, category, () => withOrderLock(found.id, async (still) => {
    const cal = await Calendar.load(db, found.id, nowOf(out));
    if (!cal) throw notFound();
    const order = cal.order;
    if (order.status !== "pending" || !isWordpressImport(order)) throw new ValidationError("Only a pending plan migrated from WordPress can be started here");
    if (cal.deliveries.size) throw new ValidationError("This plan already has deliveries");
    const freq = await out.deps.freq(order);
    const cut = await out.deps.settings(order);
    const rows = buildBoundedDeliveryRows({ startDate, trips: tripsFor(freq.key, (order.eatingDays ?? []) as DayOfWeek[]), persons: order.persons, targetTiffinCount: order.tiffinCount })
      .map((r) => ({ ...r, cutoffAt: cutoffAtFor(r.deliveryDate, cut) }));
    if (!rows.length) throw new ValidationError("This plan has no tiffins left to schedule");
    assertFirstDeliveryOpen(rows[0], cal.now);
    // Bounded rows can run past durationWeeks; cover the span they actually occupy.
    const spanDays = daysBetween(startDate, rows.at(-1)!.deliveryDate) + 1;
    await assertStartable(db, { userId: order.userId, foodCategory: category, organizationId: order.organizationId, startDate, durationWeeks: Math.max(order.durationWeeks, Math.ceil(spanDays / 7)), excludeOrderId: order.id });
    cal.also(guardOp("EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'pending')", [order.id]));
    cal.also(db.update(s.orders).set({ status: "active", startDate, updatedBy: actor.userId, updatedAt: cal.now }).where(eq(s.orders.id, order.id)));
    for (const r of rows) cal.insert({ deliveryDate: r.deliveryDate, status: "scheduled", cutoffAt: r.cutoffAt, tiffinUnits: r.tiffinUnits, coversDates: r.coversDates });
    Object.assign(order, { status: "active", startDate });
    await applyHolidays(cal, out.deps, actor.userId);
    cal.also(db.insert(s.orderActivities).values({
      orderId: order.id, type: "activated", fromStatus: "pending", toStatus: "active", createdBy: actor.userId, organizationId: order.organizationId,
      note: `Started from WordPress on ${startDate}: ${order.tiffinCount} tiffins, last ${rows.at(-1)!.deliveryDate}`,
    } as never));
    await cal.commit(still);
  }));
}

/** Switch-over day: start every visible WordPress plan still waiting. One plan failing never stops the rest; each result says what happened. */
export async function startAllMigrated(db: Db, out: OrdersOutside, actor: StaffActor, fromDate: string): Promise<{ started: number; failed: { deploymentId: string; error: string }[] }> {
  if (noVisibleOrgs(actor.visible)) return { started: 0, failed: [] };
  const waiting = await db.select({ id: s.orders.id, deploymentId: s.orders.deploymentId, startDate: s.orders.startDate }).from(s.orders)
    .where(and(eq(s.orders.status, "pending"), like(s.orders.deploymentId, `${WP_PREFIX}%`), orgScope(s.orders.organizationId, actor.visible))).orderBy(asc(s.orders.deploymentId));
  let started = 0;
  const failed: { deploymentId: string; error: string }[] = [];
  for (const o of waiting) {
    try {
      await startMigrated(db, out, actor, o.id, o.startDate > fromDate ? o.startDate : fromDate);
      started++;
    } catch (e) {
      failed.push({ deploymentId: o.deploymentId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { started, failed };
}

async function anyRow(db: Db, ids: string[], q: (part: string[]) => Promise<unknown[]>): Promise<boolean> {
  for (const part of chunks(ids)) if ((await q(part)).length) return true;
  return false;
}

/**
 * Why this order's start date can't move, or null when it can: nothing has happened yet (every delivery before its cutoff; the customer
 * has not moved, swapped, added tiffins or picked dishes). `reset` (staff override) checks only what can't be undone: a delivery already
 * pushed to OptimoRoute or completed.
 */
export async function startChangeBlocker(db: Db, orderId: string, status: string, reset = false, now = Date.now()): Promise<string | null> {
  if (status !== "active" && status !== "pending" && status !== "waitlisted") return "Only a plan that hasn't started can move its start date";
  const all = await db.select({ id: s.deliveries.id, status: s.deliveries.status, cutoffAt: s.deliveries.cutoffAt, holidayId: s.deliveries.holidayId, routeSyncedAt: s.deliveries.routeSyncedAt, optimoCompletionStatus: s.deliveries.optimoCompletionStatus })
    .from(s.deliveries).where(eq(s.deliveries.orderId, orderId));
  // A row a holiday closed was paused by the kitchen, not the customer; the rebuild re-applies holidays.
  const rows = all.filter((d) => !(d.status === "paused" && d.holidayId != null));
  if (reset) return all.some((d) => d.routeSyncedAt != null || d.optimoCompletionStatus != null) ? START_PUSHED_TO_OPTIMO : null;
  if (rows.some((d) => isCutoffPassed(d.cutoffAt, now))) return START_PAST_CUTOFF;
  if (rows.some((d) => d.status !== "scheduled" && d.status !== "paused")) return "The customer has already held or moved a delivery";
  const ids = all.map((d) => d.id);
  const touched =
    (await db.select({ id: s.mealSelections.id }).from(s.mealSelections).where(eq(s.mealSelections.orderId, orderId)).limit(1)).length > 0
    || (ids.length > 0 && (await db.select({ id: s.deliveryMoves.id }).from(s.deliveryMoves).where(eq(s.deliveryMoves.orderId, orderId)).limit(1)).length > 0)
    || await anyRow(db, ids, (p) => db.select({ id: s.deliveryCategorySwaps.id }).from(s.deliveryCategorySwaps).where(inArray(s.deliveryCategorySwaps.deliveryId, p)).limit(1))
    || await anyRow(db, ids, (p) => db.select({ id: s.deliveryExtraTiffins.id }).from(s.deliveryExtraTiffins).where(inArray(s.deliveryExtraTiffins.deliveryId, p)).limit(1))
    // Meal plans: a chosen count, on a delivery or still held from checkout. Automatic counts don't block.
    || await anyRow(db, ids, (p) => db.select({ id: s.deliveryDishPicks.id }).from(s.deliveryDishPicks).where(and(inArray(s.deliveryDishPicks.deliveryId, p), gt(s.deliveryDishPicks.quantity, 0))).limit(1))
    || (await db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, orderId), sql`json_array_length(coalesce(${s.orders.draftDishPicks}, '[]')) > 0`)).limit(1)).length > 0;
  return touched ? "The customer has already changed this plan's deliveries or dishes" : null;
}

/** The customer's start-date picker. `customerId` must own the order: anyone else's reads as missing. Always returned so the button always shows; `blockedReason` greys it out. */
export async function customerStartChange(db: Db, out: OrdersOutside, customerId: string, orderId: string): Promise<CustomerStartChange | null> {
  const [order] = await db.select({
    id: s.orders.id, userId: s.orders.userId, status: s.orders.status, startDate: s.orders.startDate, foodCategory: s.plans.foodCategory, trialLength: s.orders.trialLength, trialWeekdays: s.orders.trialWeekdays,
    frequencyKey: s.deliveryFrequencies.key, frequencyWeekdays: s.deliveryFrequencies.weekdays,
  }).from(s.orders).innerJoin(s.plans, eq(s.plans.id, s.orders.planId)).innerJoin(s.deliveryFrequencies, eq(s.deliveryFrequencies.id, s.orders.frequencyId))
    .where(and(eq(s.orders.id, orderId), eq(s.orders.userId, customerId))).limit(1);
  if (!order) return null;
  const app = await out.app();
  const today = orderToday(app, order.foodCategory, nowOf(out));
  const trial = order.trialLength != null;
  const allowedDays = trial ? (order.trialWeekdays ?? []) : frequencyStartDays({ key: order.frequencyKey, weekdays: order.frequencyWeekdays });
  const tomorrow = trial ? earliestTrialIso(today, allowedDays) : addDaysIso(utcIso(today), 1);
  const [closedDates, otherPlanEnd] = await Promise.all([checkoutHolidayDates(db, tomorrow), earliestNewPlanStart(db, customerId, order.foodCategory, order.id)]);
  const { minDate } = startWindow(tomorrow, otherPlanEnd, allowedDays, new Set(closedDates));
  const base = { startDate: order.startDate, minDate, allowedDays, closedDates };
  const blocker = await startChangeBlocker(db, order.id, order.status, false, nowOf(out));
  if (!blocker) return { ...base, blockedReason: null };
  const started = order.startDate <= appTodayIso(app.timezone, nowOf(out)) || blocker.startsWith("This plan has started") || blocker.startsWith("Only a plan");
  return { ...base, blockedReason: started ? "Your plan has already started, so its start date can't change." : "You've already moved, swapped or picked dishes on this plan. Contact support to change the start date." };
}

// Re-pause rebuilt deliveries on the dates the customer had paused. A date the new schedule no longer delivers (or whose cutoff passed, under
// force) goes back to the hold budget.
function carryPausedDates(cal: Calendar, dates: string[]): void {
  const targets = [...cal.deliveries.values()].filter((r) => r.status === "scheduled" && dates.includes(r.deliveryDate)).map((r) => r.id);
  const kept = new Set(pauseRows(cal, targets).map((r) => r.deliveryDate));
  const dropped = dates.filter((d) => !kept.has(d));
  if (!dropped.length) return;
  const logs = [...cal.pauses].sort((a, b) => b.createdAt - a.createdAt);
  const refunds = new Map<string, string[]>();
  for (const d of dropped) {
    const log = logs.find((l) => l.deliveryDates?.includes(d));
    if (log) refunds.set(log.id, [...(refunds.get(log.id) ?? log.releasedDates ?? []), d]);
  }
  for (const [id, releasedDates] of refunds) cal.updatePause(id, { releasedDates });
}

/**
 * Admin: move a plan's start before it starts. Its untouched deliveries are rebuilt from the new date in ONE guarded batch. An eating-days
 * plan lays out its paid tiffin count rather than whole weeks. `force` (staff with order:write, gated by the caller) ignores the cutoff;
 * `reset` moves it even after the customer moved, swapped, added or picked dishes: those are wiped.
 */
export async function changeStartDate(db: Db, out: OrdersOutside, actor: StaffActor, orderId: string, startDate: string, opts: { force?: boolean; reset?: boolean } = {}): Promise<void> {
  const force = opts.force === true;
  const reset = opts.reset === true;
  const found = await visibleOrder(db, orderId, actor.visible);
  const app = await out.app();
  const category = await foodCategoryOf(db, found.planId);
  await withPlanStart(found.userId, category, () => withOrderLock(found.id, async (still) => {
    const cal = await Calendar.load(db, found.id, nowOf(out));
    if (!cal) throw notFound();
    const order = { ...cal.order };
    const blocker = await startChangeBlocker(db, order.id, order.status, reset, cal.now);
    if (blocker) throw new ValidationError(blocker);
    if (startDate === order.startDate) return;
    const today = force ? appToday(app.timezone, undefined, cal.now) : orderToday(app, category, cal.now);
    if (order.trialLength != null) {
      assertTrialStart(startDate, order.trialWeekdays ?? [], today);
    } else {
      const freq = await out.deps.freq(order);
      validateStartDate(startDate, frequencyStartDays(freq), today);
    }
    // Waitlisted/pending plans hold no days yet; they meet the overlap guard when they activate.
    await assertStartable(db, { userId: inOrderStatuses(RUNNING, order.status) ? order.userId : null, foodCategory: category, organizationId: order.organizationId, startDate, durationWeeks: order.durationWeeks, excludeOrderId: order.id });

    cal.also(guardOp("EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = ? AND start_date = ?)", [order.id, order.status, order.startDate]));
    if (reset) cal.also(db.delete(s.mealSelections).where(eq(s.mealSelections.orderId, order.id)));
    cal.also(db.update(s.orders).set({ startDate, ...(reset ? { draftDishPicks: null } : {}), updatedBy: actor.userId, updatedAt: cal.now }).where(eq(s.orders.id, order.id)));
    Object.assign(cal.order, { startDate, ...(reset ? { draftDishPicks: null } : {}) });
    if (cal.deliveries.size) {
      // Customer pauses (not holiday closures) survive the rebuild by date.
      const pausedDates = [...cal.deliveries.values()].filter((r) => r.status === "paused" && r.holidayId == null).map((r) => r.deliveryDate);
      for (const id of [...cal.deliveries.keys()]) cal.remove(id);
      const bounded = order.trialLength == null && !!order.eatingDays?.length;
      if (bounded) {
        const freq = await out.deps.freq(order);
        const trips = planWeek(orderDeliveryDays({ frequencyKey: freq.key, weekdays: freq.weekdays, includeSaturday: false, includeSunday: false }), order.eatingDays as DayOfWeek[]);
        if (!trips) throw new ValidationError("An eating day falls before the first delivery day of this frequency");
        const rows = buildBoundedDeliveryRows({ startDate, trips, persons: order.persons, targetTiffinCount: order.tiffinCount });
        if (!rows.length) throw new ValidationError("This plan has no tiffins left to schedule");
        const cut = await out.deps.settings(order);
        for (const r of rows) cal.insert({ deliveryDate: r.deliveryDate, status: "scheduled", cutoffAt: cutoffAtFor(r.deliveryDate, cut), tiffinUnits: r.tiffinUnits, coversDates: r.coversDates });
      } else {
        await stageDeliveries(cal, out.deps);
      }
      await applyHolidays(cal, out.deps, actor.userId);
      const placed = [...cal.deliveries.values()].sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
      if (!force) assertFirstDeliveryOpen(placed[0], cal.now);
      if (pausedDates.length) carryPausedDates(cal, pausedDates);
      if (bounded && placed.length) {
        // The overlap guard reads durationWeeks: keep it at the span these rows occupy.
        const spanDays = daysBetween(startDate, placed.at(-1)!.deliveryDate) + 1;
        cal.also(db.update(s.orders).set({ durationWeeks: Math.max(1, Math.ceil(spanDays / 7)) }).where(eq(s.orders.id, order.id)));
      }
    }
    cal.also(db.insert(s.orderActivities).values({
      orderId: order.id, type: "note", createdBy: actor.userId, organizationId: order.organizationId,
      note: `Start date moved from ${order.startDate} to ${startDate}${force ? " (forced past cutoff)" : ""}${reset ? " (customer's moves, swaps, extras and dish picks reset)" : ""}`,
    } as never));
    await cal.commit(still);
  }));
}

const upper = (d: readonly string[]) => d.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(", ");

/**
 * Admin: change which days the customer eats. The delivery days and the tiffin balance stay; only deliveries nobody has touched are laid
 * out again (one guarded batch). Delivered, held, moved, swapped, re-addressed and routed rows keep their date.
 */
export async function changeEatingDays(db: Db, out: OrdersOutside, actor: StaffActor, orderId: string, days: DayOfWeek[]): Promise<void> {
  const found = await visibleOrder(db, orderId, actor.visible);
  const app = await out.app();
  await withOrderLock(found.id, async (still) => {
    const cal = await Calendar.load(db, found.id, nowOf(out));
    if (!cal) throw notFound();
    const order = { ...cal.order };
    if (!inOrderStatuses(ONGOING, order.status)) throw new ValidationError("Eating days can only change on a plan that is running or waiting to start");
    if (order.trialLength != null) throw new ValidationError("A trial's days come from its trial schedule");
    if (isQuantityOrder(order)) throw new ValidationError("A meal plan has no eating days to change");
    const cut = await out.deps.settings(order);

    // WordPress plans all ride the 5-day route; one imported as MWF moves onto it here.
    const [freq] = await db.select({ id: s.deliveryFrequencies.id, key: s.deliveryFrequencies.key, weekdays: s.deliveryFrequencies.weekdays }).from(s.deliveryFrequencies)
      .where(isWordpressImport(order) ? eq(s.deliveryFrequencies.key, "5_day") : eq(s.deliveryFrequencies.id, order.frequencyId)).limit(1);
    if (!freq) throw new ValidationError("Delivery frequency not found");
    const toFiveDay = freq.id !== order.frequencyId;
    const frequency = { frequencyKey: freq.key, weekdays: freq.weekdays as DayOfWeek[] | null };
    const deliveryDays = orderDeliveryDays({ ...frequency, includeSaturday: false, includeSunday: false });
    const size = await out.deps.mealSize(order);
    const err = eatingDaysError(deliveryDays, days, { min: app.minTiffinsPerWeek, max: app.maxTiffinsPerWeek })
      ?? planDaysError({ eatingDays: days, servesWeekends: size.servesWeekends, allowed: size.allowedDays, trial: false });
    if (err) throw new ValidationError(err);
    const trips = planWeek(deliveryDays, days)!;
    const next = trips.flatMap((t) => t.days);
    const before = (order.eatingDays as DayOfWeek[] | null) ?? planDeliveryDays(order, { key: freq.key, weekdays: frequency.weekdays });
    // planWeek lists a weekly option's days Sunday-first, the stored days run Monday-first: compare as sets.
    if ([...before].sort().join() === [...next].sort().join() && !toFiveDay) return;

    const rows = [...cal.deliveries.values()].map((r) => ({ ...r }));
    const linked = (r: DeliveryRow) => [r.mergedIntoDeliveryId, r.makeupForDeliveryId, r.complimentaryForDeliveryId];
    const edited = new Set([...cal.swaps.entries(), ...cal.extras.entries()].filter(([, v]) => v.length).map(([id]) => id));
    const tied = new Set([...edited, ...cal.moves.flatMap((m) => [m.fromDeliveryId, m.toDeliveryId]), ...rows.flatMap(linked)]);
    const now = cal.now;
    const open = rows.filter((r) => r.status === "scheduled" && !isCutoffPassed(r.cutoffAt, now) && !r.routeSyncedAt && !r.optimoCompletionStatus
      && r.complimentaryNote == null && r.addressLine == null && r.addressId == null
      && linked(r).every((x) => x == null) && !tied.has(r.id)
      // A day a holiday added keeps its link to the closed day; the ordinary rows are laid around it.
      && r.holidayExtraForDeliveryId == null);
    const units = open.reduce((n, r) => n + r.tiffinUnits, 0);
    // A tiffin moved to its own later day and not touched since: it can follow the plan's end.
    const movable = rows.filter((r) => r.makeupForDeliveryId != null && r.status === "scheduled" && !isCutoffPassed(r.cutoffAt, now)
      && !r.routeSyncedAt && !r.optimoCompletionStatus && r.complimentaryNote == null && r.addressLine == null && r.addressId == null
      && r.mergedIntoDeliveryId == null && r.complimentaryForDeliveryId == null && !edited.has(r.id)
      && (r.coversDates == null || (r.coversDates.length === 1 && r.coversDates[0] === r.deliveryDate))
      && !rows.some((o) => o.mergedIntoDeliveryId === r.id || o.complimentaryForDeliveryId === r.id));
    const pulled = new Map<string, string>();

    cal.also(guardOp("EXISTS (SELECT 1 FROM orders WHERE id = ? AND frequency_id = ? AND status = ?)", [order.id, order.frequencyId, order.status]));
    const laid: { deliveryDate: string; tiffinUnits: number; coversDates: string[]; cutoffAt: number }[] = [];
    if (units > 0) {
      // Never earlier than the first open delivery: a plan that hasn't started stays put.
      const start = open.map((r) => r.deliveryDate).sort()[0]!;
      const openIds = new Set(open.map((r) => r.id));
      const dropped = dropVoidRows(cal, rows.filter((r) => r.status === "cancelled" && r.deliveryDate >= start).map((r) => r.deliveryDate));
      const kept = rows.filter((r) => !dropped.has(r.id));
      const taken = new Set(kept.filter((r) => !openIds.has(r.id) && r.deliveryDate >= start).map((r) => r.deliveryDate));
      // Padded so the rows skipped for a kept date never run the candidates short.
      const candidates = buildBoundedDeliveryRows({ startDate: start, trips, persons: order.persons, targetTiffinCount: units + (taken.size + 1) * 7 * order.persons });
      let left = units;
      for (const c of candidates) {
        if (left <= 0) break;
        if (taken.has(c.deliveryDate)) continue;
        const tiffinUnits = Math.min(c.tiffinUnits, left);
        laid.push({ deliveryDate: c.deliveryDate, tiffinUnits, coversDates: c.coversDates.slice(0, Math.ceil(tiffinUnits / order.persons)), cutoffAt: cutoffAtFor(c.deliveryDate, cut) });
        left -= tiffinUnits;
      }
      if (left > 0) throw new ValidationError("Couldn't fit the remaining tiffins on these days");
      for (const id of openIds) cal.remove(id);
      for (const r of laid) cal.insert({ ...r, status: "scheduled" });

      // A moved tiffin parked after the old last day would be stranded when the plan gets shorter: bring it up to the first free days
      // after the new end. Never pushed later. A cancelled row a move still points at survives dropVoidRows; it's no plan day either.
      const end = [...laid.map((r) => r.deliveryDate), ...kept.filter((r) => !openIds.has(r.id) && !movable.some((m) => m.id === r.id) && r.status !== "cancelled").map((r) => r.deliveryDate)].sort().at(-1)!;
      const free = candidates.map((c) => c.deliveryDate).filter((d) => d > end && !taken.has(d));
      const tail = movable.filter((r) => r.deliveryDate > end).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
      for (const [i, r] of tail.entries()) {
        const to = free[i];
        if (!to || to >= r.deliveryDate) break;
        cal.update(r.id, { deliveryDate: to, coversDates: r.coversDates && [to], cutoffAt: cutoffAtFor(to, cut) });
        cal.also(db.update(s.deliveryMoves).set({ toEatDate: to }).where(and(eq(s.deliveryMoves.toDeliveryId, r.id), eq(s.deliveryMoves.toEatDate, r.deliveryDate))));
        pulled.set(r.id, to);
      }
    }

    // The overlap guard reads durationWeeks; keep it covering a plan that now runs longer.
    const last = [...laid.map((r) => r.deliveryDate), ...rows.filter((r) => !open.some((o) => o.id === r.id) && r.status === "scheduled").map((r) => pulled.get(r.id) ?? r.deliveryDate)].sort().at(-1);
    const spanWeeks = last ? Math.ceil((daysBetween(order.startDate, last) + 1) / 7) : 0;
    const patch = { frequencyId: freq.id, eatingDays: next, includeSaturday: next.includes("sat"), includeSunday: next.includes("sun"), durationWeeks: Math.max(order.durationWeeks, spanWeeks) };
    cal.also(db.update(s.orders).set({ ...patch, updatedBy: actor.userId, updatedAt: cal.now }).where(eq(s.orders.id, order.id)));
    Object.assign(cal.order, patch);
    // The new layout can land a day on a declared holiday; close it like any other schedule write.
    await applyHolidays(cal, out.deps, actor.userId);
    cal.also(db.insert(s.orderActivities).values({
      orderId: order.id, type: "note", createdBy: actor.userId, organizationId: order.organizationId,
      note: (before.join() === next.join() ? `Delivery moved to 5 days a week, eating ${upper(next)}` : `Eating days changed from ${upper(before)} to ${upper(next)}`)
        + (toFiveDay && before.join() !== next.join() ? ", delivery now 5 days a week" : "")
        + (laid.length ? `. ${units} upcoming tiffin${units === 1 ? "" : "s"} rescheduled` : "")
        + (pulled.size ? `, ${pulled.size} moved tiffin${pulled.size === 1 ? "" : "s"} brought forward` : "")
        + (laid.length ? `, last delivery ${last}` : ""),
    } as never));
    await cal.commit(still);
  });
}

/** Terminal. The order must be visible to the actor; the cancel is cancelOrderD1's one guarded batch. Returns the synced route stops for the caller to remove from OptimoRoute outside. */
export async function cancelOrder(db: Db, actor: StaffActor, orderId: string, o: Parameters<typeof cancelOrderD1>[2] = {}): Promise<SyncedStop[]> {
  await visibleOrder(db, orderId, actor.visible);
  return cancelOrderD1(db, orderId, { ...o, actorId: actor.userId });
}

export type OrderSortColumn = "name" | "deployment" | "status" | "start" | "total" | "created" | "flagged";

export type OrderListRow = {
  publicId: string;
  deploymentId: string;
  fullName: string;
  city: string;
  planKey: string;
  status: string;
  /** Latest payment row status when present — drives the Payment review badge overlay. */
  paymentStatus: string | null;
  startDate: string;
  total: string;
  createdAt: number;
  ownerId: string | null;
  ownerName: string | null;
  trial: boolean;
  lookOut: boolean;
  lookOutNote: string | null;
  lookOutAt: number | null;
  /** Free tiffins staff gave on top of the plan. */
  freeTiffins: number;
};

export type OrderPaymentDetail = {
  publicId: string;
  amount: string;
  status: (typeof s.payments.$inferSelect)["status"];
  method: (typeof s.payments.$inferSelect)["method"];
  reference: string | null;
  proof: PaymentProof | null;
  claimedAt: number | null;
  capturedAt: number | null;
  createdAt: number;
  note: string | null;
  // Public thumb URL for inline display; null when no proof.
  proofThumbUrl: string | null;
  // Token-gated href for the secured original; null when no proof.
  proofHref: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  surchargeAmount: string;
  taxSource: string | null;
  providerRef: string | null;
  providerCheckedAt: number | null;
  expiresAt: number | null;
  addonRequest: AddonRequest | null;
};

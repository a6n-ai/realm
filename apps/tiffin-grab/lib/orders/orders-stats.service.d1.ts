import { zonedDateIso } from "@foundry/commons";
import { addDaysIso, DAY_MS } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import { and, inArray, isNotNull, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { previousDays } from "@/lib/analytics/date-presets";
import { zonedRangeMs } from "@/lib/dates/epoch-window";
import { freeTiffinsWhere, lastTiffinSql, laterOrderSql, paymentReviewWhere, type FreeTiffinRange } from "@/lib/orders/queries.d1";
import { BOOKED, ONGOING, RUNNING, RUNNING_OR_DONE, STARTING_SOON } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { PENDING } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type OrdersOverview = {
  newOrders: { count: number; prevCount: number; returning: number };
  startingSoon: { count: number; unpaid: number; waitlisted: number };
  running: { count: number; trials: number };
  renewals: { ended: number; renewed: number };
  cancelled: { count: number; prevCount: number };
};

const n = (v: unknown) => Number(v ?? 0);

/**
 * Header cards for the Orders page. Period figures cover [from, to] (epoch ms, inclusive) and
 * compare against the same-length window just before it; "now" figures ignore the range.
 */
export async function getOrdersOverview(
  db: Db,
  range: { from: number; to: number },
  visible: Visible,
  opts: { timezone?: string; now?: number } = {},
): Promise<OrdersOverview> {
  if (noVisibleOrgs(visible)) {
    return {
      newOrders: { count: 0, prevCount: 0, returning: 0 },
      startingSoon: { count: 0, unpaid: 0, waitlisted: 0 },
      running: { count: 0, trials: 0 },
      renewals: { ended: 0, renewed: 0 },
      cancelled: { count: 0, prevCount: 0 },
    };
  }
  const now = opts.now ?? Date.now();
  const timezone = opts.timezone ?? (await getAppSettingsD1(db, now)).timezone;
  const inOrgs: SQL | undefined = orgScope(s.orders.organizationId, visible);
  const between = (col: SQL | AnyColumn, r: { from: number; to: number }) => sql`${col} between ${r.from} and ${r.to}`;

  const today = zonedDateIso(now, timezone);
  const fromIso = zonedDateIso(range.from, timezone);
  const toIso = [zonedDateIso(range.to, timezone), today].sort()[0]!;
  // Only the days that have happened: 8 days of December against a full month before read as a collapse.
  const before = previousDays(fromIso, toIso < fromIso ? zonedDateIso(range.to, timezone) : toIso);
  const prev = zonedRangeMs(before.from, before.to, timezone);

  // A returning customer had an earlier non-cancelled order before this one was placed.
  const returning = sql`exists (select 1 from ${s.orders} as prior where prior.user_id = ${s.orders.userId} and prior.id <> ${s.orders.id} and prior.status <> 'cancelled' and prior.created_at < ${s.orders.createdAt})`;

  const [[o], [soon], [r], [ren], [c]] = await Promise.all([
    db
      .select({
        count: sql<number>`count(*) filter (where ${between(s.orders.createdAt, range)})`,
        prevCount: sql<number>`count(*) filter (where ${between(s.orders.createdAt, prev)})`,
        returning: sql<number>`count(*) filter (where ${between(s.orders.createdAt, range)} and ${returning})`,
      })
      .from(s.orders)
      .where(and(inArray(s.orders.status, [...BOOKED]), between(s.orders.createdAt, { from: prev.from, to: range.to }), inOrgs)),
    db
      .select({
        count: sql<number>`count(*)`,
        unpaid: sql<number>`count(*) filter (where ${s.orders.status} = 'pending')`,
        waitlisted: sql<number>`count(*) filter (where ${s.orders.status} = 'waitlisted')`,
      })
      .from(s.orders)
      .where(and(
        inArray(s.orders.status, [...STARTING_SOON]),
        sql`${s.orders.startDate} between ${today} and ${addDaysIso(today, 6)}`,
        inOrgs,
      )),
    db
      .select({
        count: sql<number>`count(*)`,
        trials: sql<number>`count(*) filter (where ${isNotNull(s.orders.trialLength)})`,
      })
      .from(s.orders)
      .where(and(orderStatusIn(RUNNING), inOrgs)),
    // Paid plans whose last tiffin landed in the range (up to today), and how many already have a next plan.
    fromIso > toIso
      ? Promise.resolve([{ ended: 0, renewed: 0 }])
      : db
          .select({
            ended: sql<number>`count(*)`,
            renewed: sql<number>`count(*) filter (where ${laterOrderSql})`,
          })
          .from(s.orders)
          .where(and(
            isNull(s.orders.trialLength),
            orderStatusIn(RUNNING_OR_DONE),
            sql`${lastTiffinSql} between ${fromIso} and ${toIso}`,
            inOrgs,
          )),
    // Cancelling is one-way and always logs a "cancelled" activity, so its timestamp is the cancel date.
    db
      .select({
        count: sql<number>`count(distinct ${s.orders.id}) filter (where ${between(s.orderActivities.createdAt, range)})`,
        prevCount: sql<number>`count(distinct ${s.orders.id}) filter (where ${between(s.orderActivities.createdAt, prev)})`,
      })
      .from(s.orderActivities)
      .innerJoin(s.orders, sql`${s.orders.id} = ${s.orderActivities.orderId}`)
      .where(and(
        sql`${s.orderActivities.type} = 'cancelled'`,
        between(s.orderActivities.createdAt, { from: prev.from, to: range.to }),
        inOrgs,
      )),
  ]);

  return {
    newOrders: { count: n(o?.count), prevCount: n(o?.prevCount), returning: n(o?.returning) },
    startingSoon: { count: n(soon?.count), unpaid: n(soon?.unpaid), waitlisted: n(soon?.waitlisted) },
    running: { count: n(r?.count), trials: n(r?.trials) },
    renewals: { ended: n(ren?.ended), renewed: n(ren?.renewed) },
    cancelled: { count: n(c?.count), prevCount: n(c?.prevCount) },
  };
}

// Same threshold as the Payments page overdue queue (lib/payments/payments-list.service.ts OVERDUE_DAYS).
export const OVERDUE_DAYS = 3;

export type LookOutStats = { flagged: number; running: number; unpaid: number; inRange: number };

/** Look out for cards: the flagged set ignores dates, only the last card follows the range (epoch ms). */
export async function getLookOutStats(
  db: Db,
  visible: Visible,
  range: { from: number; to: number },
  opts: { hidePayments?: boolean } = {},
): Promise<LookOutStats> {
  if (noVisibleOrgs(visible)) return { flagged: 0, running: 0, unpaid: 0, inRange: 0 };
  const [r] = await db
    .select({
      flagged: sql<number>`cast(count(*) as integer)`,
      running: sql<number>`cast(count(*) filter (where ${orderStatusIn(RUNNING)}) as integer)`,
      unpaid: opts.hidePayments ? sql<number>`0` : sql<number>`cast(count(*) filter (where ${paymentReviewWhere()}) as integer)`,
      inRange: sql<number>`cast(count(*) filter (where ${s.orders.lookOutAt} between ${range.from} and ${range.to}) as integer)`,
    })
    .from(s.orders)
    .where(and(isNotNull(s.orders.lookOutAt), orgScope(s.orders.organizationId, visible)));
  return r
    ? { flagged: n(r.flagged), running: n(r.running), unpaid: n(r.unpaid), inRange: n(r.inRange) }
    : { flagged: 0, running: 0, unpaid: 0, inRange: 0 };
}

export type PaymentReviewStats = { owed: number; needsReview: number; overdue: number };

/** Payment review cards: same rows as the tab (review-status payments on open orders), all dates. */
export async function getPaymentReviewStats(db: Db, visible: Visible, now = Date.now()): Promise<PaymentReviewStats> {
  if (noVisibleOrgs(visible)) return { owed: 0, needsReview: 0, overdue: 0 };
  const overdueBefore = now - OVERDUE_DAYS * DAY_MS;
  const [r] = await db
    .select({
      // D1 stores c.decimal money as integer cents; raw sum bypasses Drizzle's column mapper.
      owed: sql<number>`coalesce(sum(${s.payments.amount}), 0)`,
      needsReview: sql<number>`cast(count(*) filter (where ${s.payments.status} = 'pending_verification') as integer)`,
      overdue: sql<number>`cast(count(*) filter (where ${s.payments.status} = 'awaiting_payment' and ${s.payments.createdAt} < ${overdueBefore}) as integer)`,
    })
    .from(s.payments)
    .innerJoin(s.orders, sql`${s.orders.id} = ${s.payments.orderId}`)
    .where(and(
      orderStatusIn(ONGOING),
      planPaymentSql,
      paymentStatusIn(PENDING),
      orgScope(s.orders.organizationId, visible),
    ));
  return { owed: round2(n(r?.owed) / 100), needsReview: n(r?.needsReview), overdue: n(r?.overdue) };
}

export type FreeTiffinStats = { delivered: number; toDeliver: number };

/** Free tiffin cards: delivered follows the range (already capped at today); to-deliver is every later scheduled one. */
export async function getFreeTiffinStats(db: Db, visible: Visible, range: FreeTiffinRange, today: string): Promise<FreeTiffinStats> {
  if (noVisibleOrgs(visible)) return { delivered: 0, toDeliver: 0 };
  const [r] = await db
    .select({
      delivered: sql<number>`cast(count(*) filter (where ${s.deliveries.deliveryDate} between ${range.from} and ${range.to}) as integer)`,
      toDeliver: sql<number>`cast(count(*) filter (where ${s.deliveries.deliveryDate} > ${today}) as integer)`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, sql`${s.orders.id} = ${s.deliveries.orderId}`)
    .where(and(freeTiffinsWhere(), isNotNull(s.deliveries.complimentaryNote), sql`${s.deliveries.status} = 'scheduled'`, orgScope(s.orders.organizationId, visible)));
  return { delivered: n(r?.delivered), toDeliver: n(r?.toDeliver) };
}

import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { aed, dubaiDay, paidRows, revenueByDay } from "./money";
import { orderFilter, type Scope } from "./scope";

export type Slice = { label: string; value: number };

/** `names` lists the orders to review, which needs order:read and customer:read; without it that query never runs. */
export async function revenueReport(db: CrmDb, org: string, scope: Scope, { names = false, now = Date.now() } = {}) {
  const rows = paidRows(org, scope);
  const [days, [t], methods, [d], [pending], statuses, mismatched] = await Promise.all([
    revenueByDay(db, org, scope),
    db.all<{ net: number; gross: number; refunds: number; tax: number; orders: number }>(sql`SELECT coalesce(sum(net), 0) AS net,
        coalesce(sum(amount), 0) AS gross, coalesce(sum(refunded), 0) AS refunds, coalesce(sum(amount - refunded - net), 0) AS tax,
        count(DISTINCT order_id) AS orders FROM (${rows})`),
    db.all<{ method: string; fils: number }>(sql`SELECT method, sum(amount - refunded) AS fils FROM (${rows}) GROUP BY method ORDER BY fils DESC`),
    db.all<{ plan: number; coupon: number; coins: number; total: number }>(sql`SELECT coalesce(sum(discount), 0) AS plan,
        coalesce(sum(coupon_discount), 0) AS coupon, coalesce(sum(coin_discount), 0) AS coins, coalesce(sum(total), 0) AS total
      FROM orders WHERE organization_id = ${org} AND id IN (SELECT order_id FROM (${rows}) WHERE amount > refunded)
        -- Once per order, in the range that holds its first payment.
        AND NOT EXISTS (SELECT 1 FROM payments e WHERE e.order_id = orders.id AND e.organization_id = ${org} AND e.status = 'paid' AND e.amount > e.refunded AND e.paid_at < ${scope.fromMs})`),
    db.all<{ fils: number; n: number }>(sql`SELECT coalesce(sum(p.amount), 0) AS fils, count(*) AS n
      FROM payments p JOIN orders o ON o.id = p.order_id AND o.organization_id = p.organization_id
      WHERE p.organization_id = ${org} AND p.status = 'pending' AND (p.expires_at IS NULL OR p.expires_at > ${now}) AND o.status != 'cancelled' AND p.created_at >= ${scope.fromMs} AND p.created_at <= ${scope.toMs}${orderFilter(scope)}`),
    db.all<{ status: string; fils: number }>(sql`SELECT p.status, sum(p.amount) AS fils
      FROM payments p JOIN orders o ON o.id = p.order_id AND o.organization_id = p.organization_id
      WHERE p.organization_id = ${org} AND coalesce(p.paid_at, p.created_at) >= ${scope.fromMs} AND coalesce(p.paid_at, p.created_at) <= ${scope.toMs}${orderFilter(scope)}
        AND (p.status != 'pending' OR ((p.expires_at IS NULL OR p.expires_at > ${now}) AND o.status != 'cancelled'))
      GROUP BY p.status`),
    // Orders marked paid whose payments, less refunds, do not add up to the total.
    !names ? Promise.resolve([]) : db.all<{ id: string; name: string; day: string; total: number; paid: number }>(sql`SELECT o.id, c.name, ${dubaiDay(sql`o.created_at`)} AS day, o.total,
        coalesce(sum(CASE WHEN p.status = 'paid' THEN p.amount - p.refunded END), 0) AS paid
      FROM orders o JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
      LEFT JOIN payments p ON p.order_id = o.id AND p.organization_id = o.organization_id
      WHERE o.organization_id = ${org} AND o.payment_status = 'paid' AND o.status != 'cancelled'
        AND o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}${orderFilter(scope)}
      GROUP BY o.id HAVING paid != o.total ORDER BY o.created_at DESC LIMIT 100`),
  ]);
  const discounts = aed(d!.plan + d!.coupon + d!.coins);
  const list = d!.total + d!.plan + d!.coupon + d!.coins;
  return {
    days,
    net: aed(t!.net),
    gross: aed(t!.gross),
    refunds: aed(t!.refunds),
    tax: aed(t!.tax),
    collected: aed(t!.gross - t!.refunds),
    orders: t!.orders,
    avgOrder: t!.orders ? aed(t!.net / t!.orders) : null,
    pending: aed(pending!.fils),
    pendingCount: pending!.n,
    discounts,
    discountRate: list > 0 ? Math.round(((d!.plan + d!.coupon + d!.coins) / list) * 1000) / 10 : null,
    discountParts: [
      { label: "Plan discount", value: aed(d!.plan) },
      { label: "Coupon", value: aed(d!.coupon) },
      { label: "Coins", value: aed(d!.coins) },
    ] satisfies Slice[],
    methods: methods.map((m) => ({ key: m.method, value: aed(m.fils) })),
    statuses: statuses.map((s) => ({ key: s.status, value: aed(s.fils) })),
    mismatched: mismatched.map((m) => ({ ...m, total: aed(m.total), paid: aed(m.paid) })),
  };
}

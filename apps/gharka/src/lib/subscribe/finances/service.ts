import { sql } from "drizzle-orm";
import type { CrmDb } from "../../../db/client";
import { awaitsPayment } from "../../orders/pay-by";
import { vatText } from "../../vat";
import { monthOf } from "./month";

export type Bill = {
  id: string;
  planName: string;
  status: string;
  paymentStatus: string;
  /** Pay-first and not paid in full yet. */
  payFirst: boolean;
  startDate: string;
  lastDate: string | null;
  createdAt: number;
  totalAed: number;
  paidAed: number;
  discountAed: number;
  coinDiscountAed: number;
  couponCode: string | null;
  couponDiscountAed: number;
  vat: string | null;
  /** Everything paid on the bills ordered in the same month. */
  monthPaidAed: number;
};
export type Transaction = { id: string; kind: "payment" | "refund"; orderId: string; planName: string; method: string; amountAed: number; at: number };
export type Finances = { spentAed: number; savedAed: number; bills: Bill[]; transactions: Transaction[] };

type BillRow = Omit<Bill, "totalAed" | "paidAed" | "discountAed" | "coinDiscountAed" | "couponDiscountAed" | "vat" | "monthPaidAed" | "payFirst"> & { payBy: string | null; total: number; paid: number; discount: number; coinDiscount: number; couponDiscount: number; vatBps: number };
type PaymentRow = Pick<Transaction, "id" | "orderId" | "planName" | "method"> & { amount: number; refunded: number; paidAt: number; updatedAt: number };

/**
 * One customer's own money. The customer id comes from the session link, never from input, and
 * columns are listed by name: staff notes, references, recorders and Stripe ids stay on the server.
 */
export async function myFinances(db: CrmDb, org: string, customerId: string): Promise<Finances> {
  const [orders, payments] = await Promise.all([
    db.all<BillRow>(sql`SELECT o.id, coalesce(pl.name, o.plan_key) AS planName, o.status, o.payment_status AS paymentStatus, o.pay_by AS payBy, o.start_date AS startDate,
        o.created_at AS createdAt, o.total, o.discount, o.coin_discount AS coinDiscount, o.coupon_code AS couponCode, o.coupon_discount AS couponDiscount, o.vat_bps AS vatBps,
        (SELECT max(date) FROM deliveries WHERE order_id = o.id AND organization_id = ${org} AND status = 'scheduled') AS lastDate,
        (SELECT coalesce(sum(amount - refunded), 0) FROM payments WHERE order_id = o.id AND organization_id = ${org} AND status = 'paid') AS paid
      FROM orders o LEFT JOIN plans pl ON pl.organization_id = o.organization_id AND pl.key = o.plan_key
      WHERE o.customer_id = ${customerId} AND o.organization_id = ${org}
      ORDER BY o.created_at DESC`),
    db.all<PaymentRow>(sql`SELECT p.id, p.order_id AS orderId, coalesce(pl.name, o.plan_key) AS planName, p.method, p.amount, p.refunded,
        coalesce(p.paid_at, p.created_at) AS paidAt, p.updated_at AS updatedAt
      FROM payments p
      JOIN orders o ON o.id = p.order_id AND o.organization_id = p.organization_id
      LEFT JOIN plans pl ON pl.organization_id = o.organization_id AND pl.key = o.plan_key
      WHERE o.customer_id = ${customerId} AND p.organization_id = ${org} AND p.status = 'paid'`),
  ]);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0) / 100;
  const monthPaid = new Map<string, number>();
  for (const o of orders) monthPaid.set(monthOf(o.createdAt), (monthPaid.get(monthOf(o.createdAt)) ?? 0) + o.paid);
  return {
    spentAed: sum(orders.map((o) => o.paid)),
    // A discount counts as saved once money is down on a plan that still stands.
    savedAed: sum(orders.filter((o) => o.status !== "cancelled" && (o.paymentStatus === "paid" || o.paymentStatus === "partial")).map((o) => o.discount + o.couponDiscount + o.coinDiscount)),
    bills: orders.map(({ total, paid, discount, coinDiscount, couponDiscount, vatBps, payBy, ...o }) => ({
      ...o,
      totalAed: total / 100,
      paidAed: paid / 100,
      discountAed: discount / 100,
      coinDiscountAed: coinDiscount / 100,
      couponDiscountAed: couponDiscount / 100,
      payFirst: awaitsPayment({ status: o.status, payBy, paymentStatus: o.paymentStatus, total }),
      vat: vatText(total / 100, vatBps),
      monthPaidAed: (monthPaid.get(monthOf(o.createdAt)) ?? 0) / 100,
    })),
    transactions: payments
      .flatMap(({ amount, refunded, paidAt, updatedAt, ...p }): Transaction[] => [
        { ...p, kind: "payment", amountAed: amount / 100, at: paidAt },
        // shortcut: one refund line per payment, dated by its last change; read order_activity if each refund needs its own date.
        ...(refunded > 0 ? [{ ...p, id: `${p.id}_refund`, kind: "refund" as const, amountAed: refunded / 100, at: updatedAt }] : []),
      ])
      .sort((a, b) => b.at - a.at),
  };
}

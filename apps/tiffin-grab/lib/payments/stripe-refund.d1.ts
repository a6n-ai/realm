import { makePublicId } from "@foundry/database";
import { formatMoney } from "@foundry/commons";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { payments } from "@/db/d1/schema";
import { fromCents } from "@/lib/money";
import { sideEffects, type RefundSideEffects } from "./d1-seams";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";

const newLedgerId = makePublicId("led");

/**
 * Books what Stripe refunded beyond what the ledger already holds, in one statement: the delta is computed and inserted
 * together, so two events for one payment can never both book the same cents. Returns the cents booked (0 when none).
 * ledger_entries.amount holds cents on D1, so the sum needs no conversion.
 */
export async function recordRefundDelta(
  db: Db,
  i: { paymentId: string; orderId: string; userId: string; eventId: string; piId: string; amountRefundedCents: number },
): Promise<number> {
  const rows = await db.all<{ amount: number }>(sql`
    INSERT INTO ledger_entries (id, created_at, user_id, order_id, payment_id, direction, type, amount, memo, provider_event_id)
    SELECT ${newLedgerId()}, ${Date.now()}, ${i.userId}, ${i.orderId}, ${i.paymentId}, 'debit', 'refund', d.delta, ${`Stripe refund (${i.piId})`}, ${i.eventId}
    FROM (
      SELECT ${i.amountRefundedCents} - coalesce((SELECT sum(amount) FROM ledger_entries WHERE payment_id = ${i.paymentId} AND type = 'refund'), 0) AS delta
    ) d
    WHERE d.delta > 0
    RETURNING amount`);
  return rows[0]?.amount ?? 0;
}

const newActivityId = makePublicId("oac");

/**
 * Runs what follows a full refund, then marks the payment refunded LAST, so a crash anywhere leaves it 'paid' and the
 * next delivery of the webhook finishes the job. Every step before the flip must therefore be safe to repeat: the
 * activity is keyed by its note, the notice by its dedupeKey, and the seam's reverseRewards must be idempotent.
 * The guarded flip is the single winner; the return value says whether this call won it.
 */
export async function completeRefund(
  db: Db,
  i: { paymentId: string; orderId: string; userId: string | null; note: string; refundedCents: number },
  fx?: Pick<RefundSideEffects, "orderNotice" | "reverseRewards">,
): Promise<boolean> {
  const [pay] = await db.select({ status: payments.status, addon: payments.addonRequest }).from(payments).where(eq(payments.id, i.paymentId)).limit(1);
  if (!pay || pay.status === "refunded") return false;
  // Shares the settle lease: grants (coins, referrals) and their clawback never interleave. A busy lease throws so Stripe retries the webhook.
  const key = `settle:${i.paymentId}`;
  const holder = crypto.randomUUID();
  if (!(await acquireLease(key, holder, 120_000))) throw new Error(`settle in progress for ${i.paymentId}; refund will retry`);
  try {
    return await finish(db, i, pay, fx ?? sideEffects());
  } finally {
    await releaseLease(key, holder).catch(() => {});
  }
}

type Fx = Pick<RefundSideEffects, "orderNotice" | "reverseRewards">;

async function finish(db: Db, i: { paymentId: string; orderId: string; userId: string | null; note: string; refundedCents: number }, pay: { addon: unknown }, fx: Fx): Promise<boolean> {

  await db.run(sql`
    INSERT INTO order_activities (id, created_at, order_id, type, note)
    SELECT ${newActivityId()}, ${Date.now()}, ${i.orderId}, 'payment_refunded', ${i.note}
    WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${i.orderId} AND type = 'payment_refunded' AND note = ${i.note})`);
  const refunded = formatMoney(Number(fromCents(i.refundedCents)));
  await fx.orderNotice(db, i.orderId, {
    event: "refund_issued",
    title: "Your refund was issued",
    body: `We refunded ${refunded} for order {code}.`,
    href: "/me/wallet?tab=bills",
    dedupeKey: `refund_issued:${i.paymentId}`,
    vars: (o) => ({ payment: { amount: refunded, orderCode: o.code, customerName: o.customerName } }),
  });
  // An add-on payment refund leaves the plan payment paid: the order's rewards stay.
  const addon = pay.addon != null;
  if (!addon && i.userId) await fx.reverseRewards(db, { orderId: i.orderId, userId: i.userId, paymentId: i.paymentId, addon });

  const won = await db
    .update(payments)
    .set({ status: "refunded" })
    .where(and(eq(payments.id, i.paymentId), ne(payments.status, "refunded")))
    .returning({ id: payments.id });
  return won.length > 0;
}

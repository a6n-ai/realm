import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { UNPAID } from "@/lib/payments/status";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";
import { makePublicId } from "@foundry/database";

const log = createLogger("unpaid-checkouts");
const newActivityId = makePublicId("oac");
const VOID_EXPIRY = 0;
const CHARGE_LOCK_MS = 180_000;

export type UnpaidDeps = {
  /** Cancels the order (releases coins and coupons). Throws ValidationError("Order is already cancelled") on a repeat. */
  cancelOrder(db: Db, orderId: string): Promise<void>;
  /** Cancels an open PaymentIntent; "in_flight" means it may be moving money and must be left alone. */
  cancelOpenIntent(providerRef: string): Promise<"cancelled" | "in_flight" | "none">;
};

type Scope = { userId?: string; orderId?: string; expiredBefore?: number; olderThanCreatedAt?: number; olderThanOrderId?: string };

/**
 * Cancels pending, non-migrated orders whose unpaid Stripe payment matches `scope`. Each row is decided while holding the payment's
 * charge lease: payByCard holds it while an intent is created and has no providerRef yet, so a held row is mid-charge and is skipped.
 * "Older" is by created_at, never by id: ids are random on D1.
 */
async function cancelUnpaidStripeOrders(db: Db, deps: UnpaidDeps, scope: Scope, note = "Unpaid card payment expired"): Promise<number> {
  const rows = await db.all<{ id: string; pay: string }>(sql`
    SELECT o.id AS id, p.id AS pay FROM orders o JOIN payments p ON p.order_id = o.id
    WHERE o.status = 'pending' AND o.deployment_id NOT LIKE 'wc-%' AND p.method = 'stripe' AND p.status IN ('awaiting_payment','rejected') AND p.addon_request IS NULL
      AND (${scope.userId ?? null} IS NULL OR o.user_id = ${scope.userId ?? null})
      AND (${scope.orderId ?? null} IS NULL OR o.id = ${scope.orderId ?? null})
      AND (${scope.expiredBefore ?? null} IS NULL OR p.expires_at <= ${scope.expiredBefore ?? null})
      AND (${scope.olderThanCreatedAt ?? null} IS NULL OR o.created_at < ${scope.olderThanCreatedAt ?? null} OR (o.created_at = ${scope.olderThanCreatedAt ?? null} AND o.id < ${scope.olderThanOrderId ?? ""}))`);
  const seen = new Set<string>();
  let cancelled = 0;
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const key = `stripe-charge:${r.pay}`;
    const holder = crypto.randomUUID();
    if (!(await acquireLease(key, holder, CHARGE_LOCK_MS))) continue;
    try {
      const [pay] = await db.all<{ status: string; provider_ref: string | null }>(sql`SELECT status, provider_ref FROM payments WHERE id = ${r.pay}`);
      const [ord] = await db.all<{ status: string }>(sql`SELECT status FROM orders WHERE id = ${r.id}`);
      if (!pay || !["awaiting_payment", "rejected"].includes(pay.status) || ord?.status !== "pending") continue;
      if (pay.provider_ref && (await deps.cancelOpenIntent(pay.provider_ref)) === "in_flight") continue;
      await deps.cancelOrder(db, r.id);
      await db.run(sql`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ${newActivityId()}, ${Date.now()}, ${r.id}, 'note', ${note} WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${r.id} AND type = 'note' AND note = ${note})`);
      cancelled++;
    } catch (e) {
      if (e instanceof ValidationError && e.message === "Order is already cancelled") continue;
      log.error({ orderId: r.id, err: e }, "could not cancel unpaid stripe order");
    } finally {
      await releaseLease(key, holder).catch(() => {});
    }
  }
  return cancelled;
}

/** A new card checkout replaces the customer's older unpaid ones. Only older: two near-simultaneous checkouts must not cancel each other. */
export async function replaceOlderUnpaidCheckouts(db: Db, deps: UnpaidDeps, userId: string, orderId: string): Promise<number> {
  const [o] = await db.all<{ created_at: number }>(sql`SELECT created_at FROM orders WHERE id = ${orderId}`);
  if (!o) return 0;
  return cancelUnpaidStripeOrders(db, deps, { userId, olderThanCreatedAt: o.created_at, olderThanOrderId: orderId }, "Replaced by a new card checkout");
}

/** Before a fresh card order is placed: the older ones hold the customer's coins, so they must go first or the new redemption fails. */
export const cancelUnpaidCheckouts = (db: Db, deps: UnpaidDeps, userId: string) => cancelUnpaidStripeOrders(db, deps, { userId }, "Replaced by a new card checkout");

export const expireUnpaidStripeOrders = (db: Db, deps: UnpaidDeps, scope: { userId?: string; orderId?: string }, now = Date.now()) =>
  cancelUnpaidStripeOrders(db, deps, { ...scope, expiredBefore: now });

/**
 * Staff cancel: the order, then every card payment on it that could still be paid. Open intents are cancelled and add-on links voided.
 * An intent that may be moving money is left alone and noted: if it lands, settle records it on the cancelled order and flags a refund.
 */
export async function cancelOrderAndOpenPayments(db: Db, deps: UnpaidDeps, orderId: string, actorId: string | null): Promise<void> {
  await deps.cancelOrder(db, orderId);
  const open = await db.all<{ id: string; organization_id: string | null }>(sql`
    SELECT id, organization_id FROM payments WHERE order_id = ${orderId} AND method = 'stripe' AND status IN ('awaiting_payment','rejected') AND (expires_at IS NULL OR expires_at != ${VOID_EXPIRY})`);
  for (const p of open) {
    const key = `stripe-charge:${p.id}`;
    const holder = crypto.randomUUID();
    let closed = false;
    try {
      if (await acquireLease(key, holder, CHARGE_LOCK_MS)) {
        const [pay] = await db.all<{ status: string; provider_ref: string | null; addon_request: string | null }>(sql`SELECT status, provider_ref, addon_request FROM payments WHERE id = ${p.id}`);
        if (!pay || !["awaiting_payment", "rejected"].includes(pay.status)) closed = true;
        else if (pay.provider_ref && (await deps.cancelOpenIntent(pay.provider_ref)) === "in_flight") closed = false;
        else {
          // Guarded on still being unpaid, so a charge that settled a moment ago is not voided.
          if (pay.addon_request) await db.run(sql`UPDATE payments SET status = 'rejected', expires_at = ${VOID_EXPIRY}, note = 'Order cancelled' WHERE id = ${p.id} AND status IN ('awaiting_payment','rejected')`);
          closed = true;
        }
      }
    } catch (e) {
      log.error({ orderId, paymentId: p.id, err: e }, "could not close card payment on cancelled order");
      closed = true;
    } finally {
      await releaseLease(key, holder).catch(() => {});
    }
    if (!closed) {
      const text = "A card payment on this order may still be going through. Check Stripe and refund it if it lands.";
      await db.run(sql`INSERT INTO order_activities (id, created_at, order_id, type, note, created_by, organization_id) SELECT ${newActivityId()}, ${Date.now()}, ${orderId}, 'note', ${text}, ${actorId}, ${p.organization_id} WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${orderId} AND note = ${text})`);
    }
  }
}

/** The customer's own open card checkout: unpaid, plan payment (not an add-on), not expired, order still pending. Null otherwise. */
export async function findOpenCardCheckout(db: Db, paymentId: string, userId: string) {
  const [row] = await db
    .select({ order: s.orders, amount: s.payments.amount })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(
      eq(s.payments.id, paymentId),
      eq(s.payments.method, "stripe"),
      paymentStatusIn(UNPAID),
      planPaymentSql,
      or(isNull(s.payments.expiresAt), gt(s.payments.expiresAt, Date.now())),
      eq(s.orders.status, "pending"),
      eq(s.orders.userId, userId),
    ))
    .limit(1);
  return row ?? null;
}

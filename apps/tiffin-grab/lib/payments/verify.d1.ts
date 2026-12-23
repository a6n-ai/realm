import { NotFoundError, ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import { isWordpressImport } from "@/lib/orders/wordpress-import";
import type { Db } from "@/db/d1/client";
import { capturePayment, runSettleSteps, type SettleStep } from "@/lib/payments/settle.d1";
import { redeemCoupon, type RedeemCoupon } from "@/lib/coupons/coupon-redeem.d1";
import { awardReferral, type ReferralConfig } from "@/lib/referrals/referrals.d1";
import { awardOrderCoins, commitCoinRedemption, recollectLapsedCoins, settleCoinReservation, type AwardConfig } from "@/lib/wallet/wallet.d1";
import { startPaidStripeOrder, type StartDeps } from "@/lib/orders/start-paid-order.d1";

type OrderRow = {
  id: string; userId: string | null; planId: string; organizationId: string | null; startDate: string; status: string; deploymentId: string;
  total: string; pricingSnapshot: PendingSnapshot | null; isWordpressImport: boolean;
};
type PendingSnapshot = {
  taxTotal?: number;
  pendingRedemptions?: { couponPublicId: string; code: string; amount: number; redeemedByPublicId?: string | null }[];
  pendingCoinRedemption?: { coins: number; amount: number };
};

/** What verifying a payment needs from services that are not on D1 yet; each is injected so this file can be tested whole. */
export type VerifyDeps = {
  start: StartDeps;
  loadCoupon(db: Db, id: string): Promise<RedeemCoupon | null>;
  awardConfigs(db: Db): Promise<{ coins: AwardConfig; referral: ReferralConfig }>;
  /** Shifts deliveries the customer missed while unpaid (active orders only). Idempotent. */
  shiftMissedDeliveries(db: Db, orderId: string, actorId: string | null): Promise<void>;
  /** The "payment confirmed" customer notice. Keyed by payment, so a replay sends nothing new. */
  notifyApproved(db: Db, order: OrderRow, paymentId: string): Promise<void>;
  actorId?: string | null;
};

const STEP_NAMES = ["coupons", "coins", "snapshot", "start", "missed", "notice", "awards"] as const;
export const VERIFY_STEPS = STEP_NAMES;

async function loadOrder(db: Db, id: string): Promise<OrderRow> {
  const [o] = await db.all<{ id: string; user_id: string | null; plan_id: string; organization_id: string | null; start_date: string; status: string; deployment_id: string; total: number; pricing_snapshot: string | null }>(
    sql`SELECT id, user_id, plan_id, organization_id, start_date, status, deployment_id, total, pricing_snapshot FROM orders WHERE id = ${id}`);
  if (!o) throw new NotFoundError("Order not found");
  return {
    id: o.id, userId: o.user_id, planId: o.plan_id, organizationId: o.organization_id, startDate: o.start_date, status: o.status, deploymentId: o.deployment_id,
    total: (o.total / 100).toFixed(2), pricingSnapshot: o.pricing_snapshot ? (JSON.parse(o.pricing_snapshot) as PendingSnapshot) : null, isWordpressImport: isWordpressImport({ deploymentId: o.deployment_id }),
  };
}

/**
 * Verifying a payment on D1: capture is one atomic batch (single winner), everything after it is a list of resumable steps.
 * A caller that loses the capture still runs the steps, because the winner may have died: each step is idempotent and
 * marked done, so the extra run is cheap. Returns false when the steps could not all finish now (retry or the sweep finishes).
 */
export async function verifyPayment(
  db: Db,
  paymentId: string,
  deps: VerifyDeps,
  opts: { actorId?: string | null; providerEventId?: string | null; fromProvider?: boolean } = {},
): Promise<{ captured: boolean; complete: boolean }> {
  const cap = await capturePayment(db, paymentId, opts);
  const [pay] = await db.all<{ method: string; status: string }>(sql`SELECT method, status FROM payments WHERE id = ${paymentId}`);
  if (!pay) throw new NotFoundError("Payment not found");
  if (pay.status !== "paid") return { captured: false, complete: false };
  const complete = await runSettleSteps(db, paymentId, settleSteps(db, paymentId, pay.method, cap.orderId, deps));
  return { captured: cap.won, complete };
}

export function settleSteps(db: Db, paymentId: string, method: string, orderId: string, deps: VerifyDeps): SettleStep[] {
  const actor = deps.actorId ?? null;
  return [
    {
      name: "coupons",
      run: async () => {
        const o = await loadOrder(db, orderId);
        for (const r of o.pricingSnapshot?.pendingRedemptions ?? []) {
          const coupon = await deps.loadCoupon(db, r.couponPublicId);
          if (!coupon) throw new ValidationError(`Pending coupon ${r.code} no longer exists`);
          try {
            await redeemCoupon(db, { coupon, userId: o.userId!, orderId: o.id, redeemedBy: r.redeemedByPublicId ?? null, amountApplied: r.amount, deferredSettlement: true });
          } catch (e) {
            if (!(e instanceof ValidationError)) throw e;
            // The money is in and the discount was priced in: a refused redemption (per-user cap) must not hold the order's start. Staff decide on the discount.
            await deps.start.flag(db, o, `Coupon ${r.code} was applied to this paid order but could not be recorded: ${e.message}`);
          }
        }
      },
    },
    {
      name: "coins",
      run: async () => {
        const o = await loadOrder(db, orderId);
        const p = o.pricingSnapshot?.pendingCoinRedemption;
        if (!p || p.coins <= 0) return;
        const settled = await settleCoinReservation(db, { userId: o.userId!, orderId: o.id });
        if (settled.status === "none") {
          // Either nothing was reserved (debit now) or an earlier run already settled it: the commit refuses a second redemption of the order.
          try {
            await commitCoinRedemption(db, { userId: o.userId!, coins: p.coins, currencyValue: p.amount, orderId: o.id });
          } catch (e) {
            if (!(e instanceof ValidationError) || !/already redeemed/.test(e.message)) throw e;
          }
        } else if (settled.status === "expired") {
          // The hold lapsed before payment was verified: take the coins again so they cannot fund a second order. Never blocks the verify.
          const { collected, notCollected } = await recollectLapsedCoins(db, { userId: o.userId!, orderId: o.id, orderRef: o.id, coins: settled.coins });
          const text = notCollected > 0
            ? `Coin hold expired before verification — ${collected} coins taken again, ${notCollected} coins could not be collected`
            : `Coin hold expired before verification — ${collected} coins taken again`;
          await db.run(sql`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ${`oac_${crypto.randomUUID().slice(0, 12)}`}, ${Date.now()}, ${o.id}, 'payment_verified', ${text} WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${o.id} AND note = ${text})`);
        }
      },
    },
    {
      // After coupons and coins have settled, so a failed start never leaves them pending.
      name: "snapshot",
      run: async () => {
        await db.run(sql`UPDATE orders SET pricing_snapshot = json_remove(pricing_snapshot, '$.pendingRedemptions', '$.pendingCoinRedemption'), updated_at = ${Date.now()} WHERE id = ${orderId} AND (json_extract(pricing_snapshot, '$.pendingRedemptions') IS NOT NULL OR json_extract(pricing_snapshot, '$.pendingCoinRedemption') IS NOT NULL)`);
      },
    },
    {
      name: "start",
      run: async () => {
        const o = await loadOrder(db, orderId);
        if ((o.status === "pending" || o.status === "cancelled") && method === "stripe" && !o.isWordpressImport) await startPaidStripeOrder(db, o, actor, deps.start);
      },
    },
    {
      name: "missed",
      run: async () => {
        const o = await loadOrder(db, orderId);
        if (o.status === "active") await deps.shiftMissedDeliveries(db, o.id, actor);
      },
    },
    { name: "notice", run: async () => deps.notifyApproved(db, await loadOrder(db, orderId), paymentId) },
    {
      // Waitlisted orders earn in activate instead, once they go active.
      name: "awards",
      run: async () => {
        const o = await loadOrder(db, orderId);
        if (o.status !== "active") return;
        const cfg = await deps.awardConfigs(db);
        await awardReferral(db, o, "paid", cfg.referral, paymentId);
        await awardOrderCoins(db, o, "paid", { ...cfg.coins, requirePaid: paymentId });
      },
    },
  ];
}

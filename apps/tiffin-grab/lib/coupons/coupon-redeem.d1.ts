import { makePublicId } from "@foundry/database";
import { ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";

const newRedemptionId = makePublicId("cpr");
const newLedgerId = makePublicId("led");

type D1Stmt = { bind(...v: unknown[]): D1Stmt };
type D1Like = { prepare(q: string): D1Stmt; batch(s: D1Stmt[]): Promise<{ results: unknown[] }[]> };

export type RedeemCoupon = {
  id: string;
  code: string;
  kind: string;
  maxRedemptions: number | null;
  maxPerUser: number | null;
  ownerUserId: string | null;
  istDate: string | null;
};

export type RedeemInput = {
  coupon: RedeemCoupon;
  userId: string;
  orderId: string;
  redeemedBy?: string | null;
  /** Dollars. Stored as cents. */
  amountApplied: number;
  context?: Record<string, unknown> | null;
  /**
   * Payment verification: eligibility was judged when the order was priced and the customer paid the discounted price, so group membership and the
   * global and rep caps are not re-judged (a coupon that filled in a race is recorded over its cap). The per-user cap always holds: several pending
   * orders carrying one single-use coupon must not all settle. The caller flags staff when it refuses.
   */
  deferredSettlement?: boolean;
};

export const GROUP_ONLY_ERROR = "This code isn't available for your account";

/**
 * One atomic batch. The redemption row goes in only if every cap still holds (global, per user, rep daily budget; a deferred settlement skips the global and rep ones) and the
 * order has none for this coupon yet; the count bump and the discount ledger row hang off that exact row id, so a refused or
 * replayed redemption changes nothing. A replay for the same (coupon, order) is a quiet no-op.
 */
export async function redeemCoupon(db: Db, input: RedeemInput): Promise<void> {
  const { coupon: cp, userId, orderId } = input;
  const d1 = (db as unknown as { $client: D1Like }).$client;
  const now = Date.now();
  const rid = newRedemptionId();
  const repBudget = cp.kind === "rep_daily" && cp.ownerUserId != null && cp.istDate != null && cp.maxRedemptions != null;
  const cents = Math.round(input.amountApplied * 100);

  const [ins] = await d1.batch([
    d1.prepare(`
      INSERT INTO coupon_redemptions (id, created_at, coupon_id, user_id, order_id, redeemed_by, amount_applied, context)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
      WHERE NOT EXISTS (SELECT 1 FROM coupon_redemptions WHERE coupon_id = ?3 AND order_id = ?5)
        AND (?14 = 1 OR (SELECT customer_group_id FROM coupons WHERE id = ?3) IS NULL OR EXISTS (SELECT 1 FROM coin_grant_group_members m WHERE m.group_id = (SELECT customer_group_id FROM coupons WHERE id = ?3) AND m.user_id = ?4))
        AND (?14 = 1 OR ?9 IS NULL OR (SELECT redemption_count FROM coupons WHERE id = ?3) < ?9)
        AND (?10 IS NULL OR (SELECT count(*) FROM coupon_redemptions WHERE coupon_id = ?3 AND user_id = ?4) < ?10)
        AND (?14 = 1 OR ?11 = 0 OR (SELECT cast(coalesce(sum(CASE WHEN kind = 'rep_daily' THEN redemption_count ELSE 1 END), 0) AS integer) FROM coupons WHERE owner_user_id = ?12 AND ist_date = ?13 AND kind IN ('rep_daily','rep_code')) < ?9)
      RETURNING id`)
      .bind(rid, now, cp.id, userId, orderId, input.redeemedBy ?? null, cents, input.context ? JSON.stringify(input.context) : null, cp.maxRedemptions, cp.maxPerUser, repBudget ? 1 : 0, cp.ownerUserId, cp.istDate, input.deferredSettlement ? 1 : 0),
    d1.prepare(`UPDATE coupons SET redemption_count = redemption_count + 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM coupon_redemptions WHERE id = ?2)`).bind(cp.id, rid),
    d1.prepare(`
      INSERT INTO ledger_entries (id, created_at, user_id, order_id, direction, type, amount, memo)
      SELECT ?1, ?2, ?3, ?4, 'debit', 'discount', ?5, ?6 WHERE EXISTS (SELECT 1 FROM coupon_redemptions WHERE id = ?7)`)
      .bind(newLedgerId(), now, userId, orderId, cents, `Coupon ${cp.code}`, rid),
  ]);
  if ((ins!.results as unknown[]).length > 0) return;

  const [again] = await db.all<{ id: string }>(sql`SELECT id FROM coupon_redemptions WHERE coupon_id = ${cp.id} AND order_id = ${orderId} LIMIT 1`);
  if (again) return;
  if (!input.deferredSettlement) {
    const [g] = await db.all<{ gid: string | null; member: number }>(sql`SELECT customer_group_id AS gid, (SELECT count(*) FROM coin_grant_group_members m WHERE m.group_id = coupons.customer_group_id AND m.user_id = ${userId}) AS member FROM coupons WHERE id = ${cp.id}`);
    if (g?.gid != null && !g.member) throw new ValidationError(GROUP_ONLY_ERROR);
  }
  const [row] = await db.all<{ n: number }>(sql`SELECT redemption_count AS n FROM coupons WHERE id = ${cp.id}`);
  if (repBudget) {
    const [rep] = await db.all<{ n: number }>(sql`SELECT cast(coalesce(sum(CASE WHEN kind = 'rep_daily' THEN redemption_count ELSE 1 END), 0) AS integer) AS n FROM coupons WHERE owner_user_id = ${cp.ownerUserId} AND ist_date = ${cp.istDate} AND kind IN ('rep_daily','rep_code')`);
    if ((rep?.n ?? 0) >= cp.maxRedemptions!) throw new ValidationError("You have reached today's discount limit");
  }
  if (cp.maxRedemptions != null && (row?.n ?? 0) >= cp.maxRedemptions) throw new ValidationError("Coupon redemption limit reached");
  throw new ValidationError("Per-user redemption limit reached");
}

/** The statements that put an order's coupons back, in order (count first, then the redemptions): for a refund's own atomic batch. */
export function releaseCouponsStmts(orderId: string): { sql: string; params: unknown[] }[] {
  return [
    {
      sql: `UPDATE coupons SET redemption_count = max(redemption_count - (SELECT count(*) FROM coupon_redemptions r WHERE r.coupon_id = coupons.id AND r.order_id = ?1), 0)
      WHERE id IN (SELECT coupon_id FROM coupon_redemptions WHERE order_id = ?1)`,
      params: [orderId],
    },
    { sql: `DELETE FROM coupon_redemptions WHERE order_id = ?1`, params: [orderId] },
  ];
}

/** Money back means the coupon goes back: the order's redemptions go and the counts free up. The ledger keeps its discount debit (append-only). */
export async function releaseCouponsForOrder(db: Db, orderId: string): Promise<void> {
  const d1 = (db as unknown as { $client: D1Like }).$client;
  await d1.batch(releaseCouponsStmts(orderId).map((q) => d1.prepare(q.sql).bind(...q.params)));
}

import { makePublicId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { referralCoins } from "@/lib/referrals/reward";
import { earnsOrderCoins } from "@/lib/wallet/earn-coins";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";
import { creditCoins, reverseCoinAward, type AwardableOrder } from "@/lib/wallet/wallet.d1";

type Side = "referral_friend" | "referral_referrer";

export type ReferralConfig = {
  mode: "flat" | "pct";
  referrerValue: number;
  friendValue: number;
  maxPerReferrer: number | null;
  /** Coin value for pct mode; null when none is set. */
  rate: number | null;
  walletCap: number | null;
};

const newActivityId = makePublicId("oac");
class NotPaid extends Error {}
const firstName = (n: string | null) => (n ?? "").trim().split(/\s+/)[0] || "A friend";

/**
 * Pays the friend and the referrer once for the referred friend's first paid order. The claim is a guarded UPDATE that binds the
 * referral to this order (a replay for the same order passes, any other order loses); each credit is idempotent on its own
 * (source = the referral, event = the side), so a crash anywhere resumes by running this again. The referrer's cap is read before
 * it is spent, so that part runs under a per-referrer lease.
 */
export async function awardReferral(
  db: Db,
  order: AwardableOrder,
  paymentStatus: string | null,
  cfg: ReferralConfig,
  /** The order's payment: every credit is written only while it is still paid, so a refund cannot be followed by a reward. */
  requirePaid?: string,
): Promise<{ friend: number; referrer: number; skipped?: string }> {
  const none = { friend: 0, referrer: 0 };
  if (order.userId == null || !earnsOrderCoins({ total: order.total, paymentStatus })) return none;
  const [ref] = await db.all<{ id: string; referrer: string; referred: string; status: string }>(sql`SELECT id, referrer_user_id AS referrer, referred_user_id AS referred, status FROM referrals WHERE referred_user_id = ${order.userId}`);
  if (!ref || ref.status !== "joined") return none;

  const claimed = await db.all<{ id: string }>(sql`UPDATE referrals SET qualifying_order_id = ${order.id} WHERE id = ${ref.id} AND status = 'joined' AND (qualifying_order_id IS NULL OR qualifying_order_id = ${order.id}) AND NOT EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'cancelled') RETURNING id`);
  if (!claimed.length) return none;

  try {
    return await pay(db, ref, order, cfg, requirePaid);
  } catch (e) {
    // The payment was refunded (or the order cancelled) mid-award: no reward. Free the claim, so a later genuinely paid first order can still qualify.
    if (e instanceof NotPaid) {
      await db.run(sql`UPDATE referrals SET qualifying_order_id = NULL WHERE id = ${ref.id} AND qualifying_order_id = ${order.id} AND status = 'joined'`);
      return { friend: 0, referrer: 0, skipped: "not_paid" };
    }
    throw e;
  }
}

type RefRow = { id: string; referrer: string; referred: string; status: string };

async function pay(db: Db, ref: RefRow, order: AwardableOrder, cfg: ReferralConfig, requirePaid: string | undefined): Promise<{ friend: number; referrer: number; skipped?: string }> {
  const people = await db.all<{ id: string; name: string | null; status: string }>(sql`SELECT id, name, status FROM users WHERE id IN (${ref.referrer}, ${ref.referred})`);
  const friendUser = people.find((p) => p.id === ref.referred)!;
  const referrerUser = people.find((p) => p.id === ref.referrer)!;

  const finish = async (friendCoins: number, referrerCoins: number, skipReason: string | null) => {
    const done = await db.all<{ id: string }>(sql`
      UPDATE referrals SET status = ${friendCoins > 0 || referrerCoins > 0 ? "rewarded" : "ordered"}, friend_coins = ${friendCoins}, referrer_coins = ${referrerCoins}, skip_reason = ${skipReason}, updated_at = ${Date.now()}
      WHERE id = ${ref.id} AND status = 'joined' AND qualifying_order_id = ${order.id} RETURNING id`);
    if (done.length) {
      const text = `Referral: ${firstName(friendUser.name)} referred by ${firstName(referrerUser.name)} — friend +${friendCoins}, referrer +${referrerCoins} coins${skipReason ? ` (${skipReason})` : ""}`;
      await db.run(sql`INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ${newActivityId()}, ${Date.now()}, ${order.id}, 'note', ${text} WHERE NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ${order.id} AND type = 'note' AND note = ${text})`);
    }
    return { friend: friendCoins, referrer: referrerCoins, ...(skipReason ? { skipped: skipReason } : {}) };
  };

  if (cfg.referrerValue <= 0 && cfg.friendValue <= 0) return finish(0, 0, "off");
  if (cfg.mode === "pct" && cfg.rate == null) return finish(0, 0, "no_rate");

  const taxTotal = order.pricingSnapshot?.taxTotal ?? 0;
  const amount = (value: number) => referralCoins({ mode: cfg.mode, value, total: Number(order.total), taxTotal, valuePerCoin: cfg.rate });
  // "already" means this referral's credit exists from an earlier, interrupted run: count it as paid.
  const credit = async (userId: string, coins: number, eventType: Side, memo: string): Promise<number> => {
    if (coins <= 0) return 0;
    const res = await creditCoins(db, { userId, coins, eventType, sourceType: "referral", sourceId: ref.id, memo, cap: cfg.walletCap, requirePaid, requireLive: order.id });
    if (res === "not_paid") throw new NotPaid();
    return res === "credited" || res === "already" ? coins : 0;
  };

  let skip: string | null = null;
  const friendWant = amount(cfg.friendValue);
  const friendCoins = await credit(ref.referred, friendWant, "referral_friend", `Welcome reward from ${firstName(referrerUser.name)}'s referral`);
  if (friendWant > 0 && friendCoins === 0) skip = "wallet_cap";

  let referrerCoins = 0;
  const referrerWant = amount(cfg.referrerValue);
  if (referrerWant <= 0) skip ??= "off";
  else if (referrerUser.status !== "active") skip = "referrer_inactive";
  else {
    const key = `referral-cap:${ref.referrer}`;
    const holder = crypto.randomUUID();
    let got = false;
    for (let i = 0; i < 20 && !(got = await acquireLease(key, holder, 30_000)); i++) await new Promise((r) => setTimeout(r, 50));
    if (!got) throw new Error(`referrer ${ref.referrer} busy; will retry`);
    try {
      // Counted from what was actually paid (credits not taken back), not from the referral rows: those are written after the lease is released.
      const [used] = await db.all<{ n: number }>(sql`
        SELECT count(*) AS n FROM wallet_ledger w
        WHERE w.user_id = ${ref.referrer} AND w.source_type = 'referral' AND w.event_type = 'referral_referrer' AND w.source_id != ${ref.id}
          AND NOT EXISTS (SELECT 1 FROM wallet_ledger r WHERE r.source_type = 'referral_reversal' AND r.source_id = w.source_id AND r.event_type = 'referral_referrer')`);
      if (cfg.maxPerReferrer != null && (used?.n ?? 0) >= cfg.maxPerReferrer) skip = "cap";
      else {
        referrerCoins = await credit(ref.referrer, referrerWant, "referral_referrer", `Referral reward: ${firstName(friendUser.name)} joined`);
        if (referrerCoins === 0) skip = "wallet_cap";
      }
    } finally {
      await releaseLease(key, holder).catch(() => {});
    }
  }
  return finish(friendCoins, referrerCoins, skip);
}

const referralNewId = makePublicId("wlt");

/**
 * The statements that take a referral's rewards back, for an order's money going back: both awards reversed (each once), then the referral
 * marked reversed. Plain statements so a cancel can put them in its own atomic batch; they do nothing when the order has no referral or it is
 * already reversed.
 */
export function reverseReferralStmts(orderId: string, now = Date.now()): { sql: string; params: unknown[] }[] {
  const award = (side: Side, who: "referred_user_id" | "referrer_user_id") => ({
    sql: `INSERT INTO wallet_ledger (id, created_at, user_id, direction, source_type, source_id, event_type, coins, memo)
      SELECT ?, ?, w.user_id, 'debit', 'referral_reversal', r.id, ?, w.coins, 'reverses award (' || ? || ') for referral ' || r.id
      FROM referrals r JOIN wallet_ledger w ON w.source_type = 'referral' AND w.source_id = r.id AND w.event_type = ? AND w.user_id = r.${who}
      WHERE r.qualifying_order_id = ? AND r.status != 'reversed'
      ON CONFLICT (source_type, source_id, event_type) DO NOTHING`,
    params: [referralNewId(), now, side, side, side, orderId],
  });
  return [
    award("referral_friend", "referred_user_id"),
    award("referral_referrer", "referrer_user_id"),
    { sql: `UPDATE referrals SET status = 'reversed', updated_at = ? WHERE qualifying_order_id = ? AND status != 'reversed'`, params: [now, orderId] },
  ];
}

/** Money back means the rewards go back: both awards are reversed (each once), then the referral is marked reversed. */
export async function reverseReferral(db: Db, order: { id: string }): Promise<void> {
  const d1 = (db as unknown as { $client: { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<unknown> } }).$client;
  await d1.batch(reverseReferralStmts(order.id).map((q) => d1.prepare(q.sql).bind(...q.params)));
}

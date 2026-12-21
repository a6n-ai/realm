import { newId } from "@foundry/database";
import { makeCode, normalizeCode } from "@foundry/shortlinks/code";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { phoneNeedle } from "../customers/phone";
import { pageAt } from "../paging";
import { DEFAULT_RULES } from "../rules";
import { coinsEarnedOn } from "./earn";
import type { CoinListInput, CoinSettings, GiveCoinsInput } from "./schemas";

// Coins are reward points, never money: they are not in wallet_entries.

export const COIN_PAGE = 25;

/** What applies when the kitchen has no settings row: nothing is awarded. */
const OFF: CoinSettings = { coinValueFils: 10, coinEarnPct: 0, coinMaxPct: 50, referrerCoins: 0, friendCoins: 0, maxPerReferrer: null };

export type CoinEntryRow = { id: string; customerId: string; customerName: string; coins: number; kind: string; orderId: string | null; note: string | null; actorName: string | null; createdAt: number };
export type CoinBalanceRow = { customerId: string; customerName: string; phone: string | null; balance: number; lastAt: number };
export type ReferralRow = { id: string; referrerCustomerId: string; referrerName: string; friendCustomerId: string; friendName: string; status: string; orderId: string | null; referrerCoins: number; friendCoins: number; createdAt: number };
/** `earnCoins` and `earnAed`: what an order of this subtotal earns once paid, with the usable coins spent on it. */
export type UsableCoins = { balance: number; usable: number; discountAed: number; earnCoins: number; earnAed: number };
/** Coins an unpaid order will earn when it is paid. Never part of the balance. */
export type PendingCoins = { orderId: string; planName: string; startDate: string; coins: number };
export type MyCoins = {
  balance: number;
  valueAed: number;
  code: string;
  /** No staff note or name: those are for staff. */
  entries: { id: string; coins: number; kind: string; orderId: string | null; createdAt: number }[];
  referrerCoins: number;
  friendCoins: number;
  pending: PendingCoins[];
};
export type ReferralOffer = { referrerCoins: number; friendCoins: number; coinValueFils: number; coinMaxPct: number; maxPerReferrer: number | null; firstName?: string };
export type GiveCoinsResult = { ok: true; id: string } | { ok: false; code: "not_found" | "insufficient" };

const balanceOf = (org: string, customerId: string) => sql`(SELECT coalesce(sum(coins), 0) FROM coin_entries WHERE customer_id = ${customerId} AND organization_id = ${org})`;

/** The order's total less the VAT inside it, rounded as `vatInside` does (half up); `coinsEarnedOn` is its TS twin. */
const beforeVat = sql`(o.total - (2 * o.total * o.vat_bps + 10000 + o.vat_bps) / (2 * (10000 + o.vat_bps)))`;

/**
 * Awards and reverses whatever one order now calls for. Append it to the batch that changes the
 * order's payment_status or cancels it: every statement is conditional, so it is safe to run again.
 */
export function coinSync(org: string, orderId: string, at: number): SQL[] {
  const due = sql`o.id = ${orderId} AND o.organization_id = ${org} AND o.payment_status = 'paid' AND o.status <> 'cancelled'`;
  const gone = sql`(o.status = 'cancelled' OR o.payment_status = 'refunded')`;
  const into = sql`INSERT INTO coin_entries (id, created_at, organization_id, customer_id, coins, kind, order_id)`;
  const referral = (who: "referrer" | "friend") => sql`${into}
    SELECT ${newId("coi")}, ${at}, organization_id, ${sql.raw(`${who}_customer_id`)}, ${sql.raw(`${who}_coins`)}, ${`ref_${who}`}, order_id FROM referrals
    WHERE order_id = ${orderId} AND organization_id = ${org} AND status = 'rewarded' AND ${sql.raw(`${who}_coins`)} > 0
    ON CONFLICT DO NOTHING`;
  return [
    // Coins come off the total before VAT. Both sides are integers, so the division rounds down.
    sql`${into}
      SELECT ${newId("coi")}, ${at}, o.organization_id, o.customer_id, ${beforeVat} * s.coin_earn_bps / (10000 * s.coin_value_fils), 'earn', o.id
      FROM orders o JOIN app_settings s ON s.organization_id = o.organization_id
      WHERE ${due} AND ${beforeVat} * s.coin_earn_bps >= 10000 * s.coin_value_fils
      ON CONFLICT DO NOTHING`,
    // The row is settled first and the entries copy it. The limit counts only referrals that paid the referrer.
    sql`UPDATE referrals SET status = 'rewarded', order_id = ${orderId},
        referrer_coins = coalesce((SELECT CASE WHEN s.referral_max_per_referrer IS NULL
            OR (SELECT count(*) FROM referrals x WHERE x.referrer_customer_id = referrals.referrer_customer_id AND x.status = 'rewarded' AND x.referrer_coins > 0) < s.referral_max_per_referrer
          THEN s.referrer_coins ELSE 0 END FROM app_settings s WHERE s.organization_id = ${org}), 0),
        friend_coins = coalesce((SELECT friend_coins FROM app_settings WHERE organization_id = ${org}), 0)
      WHERE organization_id = ${org} AND status = 'joined' AND friend_customer_id = (SELECT o.customer_id FROM orders o WHERE ${due})`,
    referral("referrer"),
    referral("friend"),
    // Earn and referral coins go with a cancel or full refund; spent coins stay while the order still carries its discount or holds money.
    sql`${into}
      SELECT 'coi_' || lower(hex(randomblob(12))), ${at}, e.organization_id, e.customer_id, -e.coins, e.kind || '_back', e.order_id
      FROM coin_entries e JOIN orders o ON o.id = e.order_id AND o.organization_id = e.organization_id
      WHERE e.order_id = ${orderId} AND e.organization_id = ${org} AND (
        (e.kind IN ('earn', 'ref_referrer', 'ref_friend') AND ${gone})
        OR (e.kind = 'spend' AND o.status = 'cancelled' AND o.payment_status IN ('unpaid', 'refunded')
          AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status <> 'cancelled')))
      ON CONFLICT DO NOTHING`,
    sql`UPDATE referrals SET status = 'reversed' WHERE order_id = ${orderId} AND organization_id = ${org} AND status = 'rewarded'
      AND EXISTS (SELECT 1 FROM orders o WHERE o.id = ${orderId} AND o.organization_id = ${org} AND ${gone})`,
  ];
}

/**
 * The statements that spend coins on an order being written. `guard` goes first in the batch and raises,
 * failing all of it, when the balance no longer covers the coins; `entry` goes after the order insert.
 * `when` is the condition the order insert itself has.
 */
export function coinSpend(org: string, customerId: string, orderId: string, coins: number, { userId, at, when = sql`1 = 1` }: { userId: string; at: number; when?: SQL }) {
  return {
    guard: sql`SELECT CASE WHEN ${when} AND ${balanceOf(org, customerId)} < ${coins} THEN json('coins') END`,
    entry: sql`INSERT INTO coin_entries (id, created_at, created_by, organization_id, customer_id, coins, kind, order_id)
      SELECT ${newId("coi")}, ${at}, ${userId}, ${org}, ${customerId}, ${-coins}, 'spend', ${orderId}
      WHERE EXISTS (SELECT 1 FROM orders WHERE id = ${orderId})`,
  };
}

/**
 * Links a new customer to whoever's code they came with. Refused for their own code, a second referrer,
 * someone who has already paid for an order, or a referrer they themselves referred.
 * Refused too while neither side gets coins, so nothing is banked to pay out once rewards are switched on.
 */
export async function attachReferral(db: CrmDb, org: string, friendCustomerId: string, code: string, now: () => number = Date.now): Promise<boolean> {
  const clean = normalizeCode(code);
  if (!clean) return false;
  const id = newId("ref");
  await db.run(sql`INSERT INTO referrals (id, created_at, organization_id, referrer_customer_id, friend_customer_id)
    SELECT ${id}, ${now()}, ${org}, r.id, f.id FROM customers r JOIN customers f ON f.id = ${friendCustomerId} AND f.organization_id = r.organization_id
    WHERE r.referral_code = ${clean} AND r.organization_id = ${org} AND r.id <> f.id
      AND EXISTS (SELECT 1 FROM app_settings WHERE organization_id = ${org} AND (referrer_coins > 0 OR friend_coins > 0))
      AND NOT EXISTS (SELECT 1 FROM payments WHERE customer_id = f.id AND status = 'paid')
      AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = f.id AND status <> 'cancelled')
      AND NOT EXISTS (SELECT 1 FROM referrals WHERE referrer_customer_id = f.id AND friend_customer_id = r.id)
    ON CONFLICT DO NOTHING`);
  return (await db.all(sql`SELECT 1 FROM referrals WHERE id = ${id}`)).length > 0;
}

export function createCoinService(db: CrmDb, org: string, now: () => number = Date.now) {
  async function settings(): Promise<CoinSettings> {
    const [r] = await db.all<{ coin_value_fils: number; coin_earn_bps: number; coin_max_pct: number; referrer_coins: number; friend_coins: number; referral_max_per_referrer: number | null }>(
      sql`SELECT coin_value_fils, coin_earn_bps, coin_max_pct, referrer_coins, friend_coins, referral_max_per_referrer FROM app_settings WHERE organization_id = ${org}`,
    );
    return r
      ? { coinValueFils: r.coin_value_fils, coinEarnPct: r.coin_earn_bps / 100, coinMaxPct: r.coin_max_pct, referrerCoins: r.referrer_coins, friendCoins: r.friend_coins, maxPerReferrer: r.referral_max_per_referrer }
      : OFF;
  }

  /** What a paid order of this total (VAT included, at `vatBps`) earns today, in coins and AED; 0 while earning is off. */
  async function earnOn(totalFils: number, vatBps: number): Promise<{ coins: number; aed: number }> {
    const s = await settings();
    const coins = coinsEarnedOn(totalFils, Math.round(s.coinEarnPct * 100), s.coinValueFils, vatBps);
    return { coins, aed: (coins * s.coinValueFils) / 100 };
  }

  /** The customer's own orders still waiting for payment and the coins each will earn. Cancelled orders earn nothing. */
  async function pending(customerId: string): Promise<PendingCoins[]> {
    const [s, rows] = await Promise.all([
      settings(),
      db.all<{ orderId: string; planName: string; startDate: string; total: number; vatBps: number }>(sql`SELECT o.id AS orderId, coalesce(p.name, o.plan_key) AS planName, o.start_date AS startDate, o.total, o.vat_bps AS vatBps
        FROM orders o LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
        WHERE o.customer_id = ${customerId} AND o.organization_id = ${org} AND o.payment_status IN ('unpaid', 'partial') AND o.status <> 'cancelled'
        ORDER BY o.created_at DESC, o.id`),
    ]);
    const bps = Math.round(s.coinEarnPct * 100);
    return rows.map(({ total, vatBps, ...o }) => ({ ...o, coins: coinsEarnedOn(total, bps, s.coinValueFils, vatBps) })).filter((o) => o.coins > 0);
  }

  async function balance(customerId: string): Promise<number> {
    const [b] = await db.all<{ n: number }>(sql`SELECT ${balanceOf(org, customerId)} AS n`);
    return b!.n;
  }

  /** The most coins this customer may put on a subtotal (fils, after discounts). The client never picks the number. */
  async function usable(customerId: string, subtotal: number) {
    const [s, held] = await Promise.all([settings(), balance(customerId)]);
    const coins = Math.max(0, Math.min(held, Math.floor((subtotal * s.coinMaxPct) / (100 * s.coinValueFils))));
    return { balance: held, coins, discount: coins * s.coinValueFils };
  }

  const search = (q: string | undefined, ...columns: SQL[]) =>
    q ? sql`AND (${sql.join(columns.map((c) => sql`lower(${c}) LIKE ${`%${phoneNeedle(q.toLowerCase())}%`}`), sql` OR `)})` : sql``;

  // Matching on a hidden phone number would confirm it.
  const phoneColumn = (may: readonly string[]) => (may.includes("customer:read") ? [sql`c.phone`] : []);

  return {
    settings,
    balance,
    usable,
    earnOn,
    pending,

    async forSubtotal(customerId: string, subtotalAed: number): Promise<UsableCoins> {
      const fils = Math.round(subtotalAed * 100);
      const u = await usable(customerId, fils);
      const [v] = await db.all<{ vat_bps: number }>(sql`SELECT vat_bps FROM app_settings WHERE organization_id = ${org}`);
      const earn = await earnOn(fils - u.discount, v?.vat_bps ?? 0);
      return { balance: u.balance, usable: u.coins, discountAed: u.discount / 100, earnCoins: earn.coins, earnAed: earn.aed };
    },

    async saveSettings(input: CoinSettings, actor: Actor): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour,
          coin_value_fils, coin_earn_bps, coin_max_pct, referrer_coins, friend_coins, referral_max_per_referrer)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour},
          ${input.coinValueFils}, ${Math.round(input.coinEarnPct * 100)}, ${input.coinMaxPct}, ${input.referrerCoins}, ${input.friendCoins}, ${input.maxPerReferrer})
        ON CONFLICT (organization_id) DO UPDATE SET coin_value_fils = excluded.coin_value_fils, coin_earn_bps = excluded.coin_earn_bps, coin_max_pct = excluded.coin_max_pct,
          referrer_coins = excluded.referrer_coins, friend_coins = excluded.friend_coins, referral_max_per_referrer = excluded.referral_max_per_referrer,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    /** Staff give or take. A take never goes below zero; a give works on a negative balance too. */
    async give(input: GiveCoinsInput, actor: Actor): Promise<GiveCoinsResult> {
      const [c] = await db.all(sql`SELECT 1 FROM customers WHERE id = ${input.customerId} AND organization_id = ${org}`);
      if (!c) return { ok: false, code: "not_found" };
      const id = newId("coi");
      const take = input.direction === "take";
      // The balance check sits inside the INSERT so two takes at once cannot both pass it.
      await db.run(sql`INSERT INTO coin_entries (id, created_at, created_by, organization_id, customer_id, coins, kind, note)
        SELECT ${id}, ${now()}, ${actor.userId}, ${org}, ${input.customerId}, ${take ? -input.coins : input.coins}, ${input.direction}, ${input.note}
        WHERE ${take ? sql`${balanceOf(org, input.customerId)} >= ${input.coins}` : sql`1 = 1`}`);
      const [made] = await db.all(sql`SELECT 1 FROM coin_entries WHERE id = ${id}`);
      return made ? { ok: true, id } : { ok: false, code: "insufficient" };
    },

    async ledger(input: CoinListInput, may: readonly string[]): Promise<{ rows: CoinEntryRow[]; page: number; pages: number }> {
      const from = sql`FROM coin_entries e JOIN customers c ON c.id = e.customer_id LEFT JOIN users u ON u.id = e.created_by
        WHERE e.organization_id = ${org} ${input.customerId ? sql`AND e.customer_id = ${input.customerId}` : sql``}
        ${search(input.q, sql`c.name`, sql`e.order_id`, ...phoneColumn(may))}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n ${from}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, COIN_PAGE);
      const rows = await db.all<CoinEntryRow>(sql`SELECT e.id, e.customer_id AS customerId, c.name AS customerName, e.coins, e.kind, e.order_id AS orderId, e.note,
        u.name AS actorName, e.created_at AS createdAt ${from} ORDER BY e.created_at DESC, e.rowid DESC LIMIT ${COIN_PAGE} OFFSET ${offset}`);
      return { rows, page, pages };
    },

    /** Customers who have ever had a coin movement, largest balance first. */
    async balances(input: CoinListInput, may: readonly string[]): Promise<{ rows: CoinBalanceRow[]; page: number; pages: number; totalCoins: number }> {
      const grouped = sql`FROM coin_entries e JOIN customers c ON c.id = e.customer_id
        WHERE e.organization_id = ${org} ${search(input.q, sql`c.name`, ...phoneColumn(may))} GROUP BY e.customer_id`;
      const [[n], [t]] = await Promise.all([
        db.all<{ n: number }>(sql`SELECT count(*) AS n FROM (SELECT e.customer_id ${grouped})`),
        db.all<{ total: number }>(sql`SELECT coalesce(sum(coins), 0) AS total FROM coin_entries WHERE organization_id = ${org}`),
      ]);
      const { page, pages, offset } = pageAt(n!.n, input.page, COIN_PAGE);
      const rows = await db.all<CoinBalanceRow>(sql`SELECT e.customer_id AS customerId, c.name AS customerName, ${may.includes("customer:read") ? sql`c.phone` : sql`NULL`} AS phone, sum(e.coins) AS balance,
        max(e.created_at) AS lastAt ${grouped} ORDER BY balance DESC, lastAt DESC LIMIT ${COIN_PAGE} OFFSET ${offset}`);
      return { rows, page, pages, totalCoins: t!.total };
    },

    async referrals(input: CoinListInput): Promise<{ rows: ReferralRow[]; page: number; pages: number }> {
      const from = sql`FROM referrals r JOIN customers a ON a.id = r.referrer_customer_id JOIN customers b ON b.id = r.friend_customer_id
        WHERE r.organization_id = ${org} ${search(input.q, sql`a.name`, sql`b.name`)}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n ${from}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, COIN_PAGE);
      const rows = await db.all<ReferralRow>(sql`SELECT r.id, r.referrer_customer_id AS referrerCustomerId, a.name AS referrerName,
        r.friend_customer_id AS friendCustomerId, b.name AS friendName, r.status, r.order_id AS orderId,
        r.referrer_coins AS referrerCoins, r.friend_coins AS friendCoins, r.created_at AS createdAt
        ${from} ORDER BY r.created_at DESC, r.rowid DESC LIMIT ${COIN_PAGE} OFFSET ${offset}`);
      return { rows, page, pages };
    },

    /** A customer's own coins. Makes their share code the first time. */
    async mine(customerId: string): Promise<MyCoins | null> {
      await db.run(sql`UPDATE customers SET referral_code = ${makeCode()} WHERE id = ${customerId} AND organization_id = ${org} AND referral_code IS NULL`);
      const [c] = await db.all<{ referral_code: string }>(sql`SELECT referral_code FROM customers WHERE id = ${customerId} AND organization_id = ${org}`);
      if (!c) return null;
      const [s, held, waiting, entries] = await Promise.all([
        settings(),
        balance(customerId),
        pending(customerId),
        db.all<MyCoins["entries"][number]>(sql`SELECT id, coins, kind, order_id AS orderId, created_at AS createdAt FROM coin_entries
          WHERE customer_id = ${customerId} AND organization_id = ${org} ORDER BY created_at DESC, rowid DESC LIMIT 100`),
      ]);
      return { balance: held, valueAed: (Math.max(0, held) * s.coinValueFils) / 100, code: c.referral_code, entries, referrerCoins: s.referrerCoins, friendCoins: s.friendCoins, pending: waiting };
    },

    /** Public: the offer, with the referrer's first name and nothing else about them. Null while referrals are off. */
    async offer(code?: string): Promise<ReferralOffer | null> {
      const { referrerCoins, friendCoins, coinValueFils, coinMaxPct, maxPerReferrer } = await settings();
      if (!referrerCoins && !friendCoins) return null;
      const clean = code ? normalizeCode(code) : null;
      const [c] = clean ? await db.all<{ name: string }>(sql`SELECT name FROM customers WHERE referral_code = ${clean} AND organization_id = ${org}`) : [];
      const first = c?.name.trim().split(/\s+/)[0];
      // An account made by sign-in code is named after its email address.
      return { referrerCoins, friendCoins, coinValueFils, coinMaxPct, maxPerReferrer, ...(first && !/[@\d]/.test(first) ? { firstName: first } : {}) };
    },
  };
}

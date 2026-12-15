import { newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { type CouponRefusal, couponOff } from "./pricing";
import type { SaveCouponInput } from "./schemas";

export type CouponRow = {
  id: string;
  code: string;
  pct: number | null;
  /** Fils. */
  amount: number | null;
  minOrder: number;
  startsOn: string | null;
  endsOn: string | null;
  maxUses: number | null;
  perCustomer: number | null;
  firstOrderOnly: boolean;
  active: boolean;
};
export type CouponListRow = CouponRow & { used: number };
export type CouponResult = { ok: true; id: string } | { ok: false; code: "not_found" | "duplicate" };
export type CouponCheck = { ok: true; coupon: CouponRow; off: number } | { ok: false; code: CouponRefusal; minOrder?: number };

type Raw = { id: string; code: string; pct: number | null; amount: number | null; min_order: number; starts_on: string | null; ends_on: string | null; max_uses: number | null; per_customer: number | null; first_order_only: number; active: number };
const COLUMNS = sql`id, code, pct, amount, min_order, starts_on, ends_on, max_uses, per_customer, first_order_only, active`;
const row = (r: Raw): CouponRow => ({ id: r.id, code: r.code, pct: r.pct, amount: r.amount, minOrder: r.min_order, startsOn: r.starts_on, endsOn: r.ends_on, maxUses: r.max_uses, perCustomer: r.per_customer, firstOrderOnly: r.first_order_only === 1, active: r.active === 1 });

const liveUses = (couponId: string) => sql`SELECT count(*) FROM coupon_uses WHERE coupon_id = ${couponId} AND released_at IS NULL`;

/**
 * The statements that count a coupon use on an order being written. `guard` goes first in the batch and raises,
 * failing all of it, when the coupon was retired or its total, per-customer or first-order limit was reached since it was read; the
 * limits are read from the coupon row again here. `entry` goes after the order insert. `when` is the condition the order insert has.
 */
export function couponUse(org: string, couponId: string, customerId: string, orderId: string, { userId, at, when = sql`1 = 1` }: { userId: string; at: number; when?: SQL }) {
  const refused = sql`NOT EXISTS (SELECT 1 FROM coupons k WHERE k.id = ${couponId} AND k.organization_id = ${org} AND k.active = 1
    AND (k.max_uses IS NULL OR (${liveUses(couponId)}) < k.max_uses)
    AND (k.per_customer IS NULL OR (SELECT count(*) FROM coupon_uses u WHERE u.coupon_id = k.id AND u.customer_id = ${customerId} AND u.released_at IS NULL) < k.per_customer)
    AND (k.first_order_only = 0 OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.organization_id = ${org} AND o.customer_id = ${customerId} AND o.status <> 'cancelled')))`;
  return {
    guard: sql`SELECT CASE WHEN ${when} AND ${refused} THEN json('coupon') END`,
    entry: sql`INSERT INTO coupon_uses (id, created_at, created_by, organization_id, coupon_id, customer_id, order_id)
      SELECT ${newId("cpu")}, ${at}, ${userId}, ${org}, ${couponId}, ${customerId}, ${orderId}
      WHERE EXISTS (SELECT 1 FROM orders WHERE id = ${orderId})`,
  };
}

/**
 * Keeps the use in step with the money on the order: it is given back when the order is cancelled with nothing paid or was fully refunded,
 * and taken again when money is paid on it afterwards (a late payment link or a recorded payment), so the discount is never kept for free.
 * Append it to the batch that cancels, pays or refunds; it is safe to run again.
 */
export function couponSync(org: string, orderId: string, at: number): SQL[] {
  const order = (where: SQL) => sql`EXISTS (SELECT 1 FROM orders o WHERE o.id = ${orderId} AND o.organization_id = ${org} AND ${where})`;
  return [
    sql`UPDATE coupon_uses SET released_at = ${at} WHERE order_id = ${orderId} AND organization_id = ${org} AND released_at IS NULL
      AND ${order(sql`(o.status = 'cancelled' AND o.payment_status = 'unpaid') OR o.payment_status = 'refunded'`)}`,
    sql`UPDATE coupon_uses SET released_at = NULL WHERE order_id = ${orderId} AND organization_id = ${org} AND released_at IS NOT NULL
      AND ${order(sql`o.payment_status IN ('paid', 'partial')`)}`,
  ];
}

export function createCouponService(db: CrmDb, org: string, now: () => number = Date.now) {
  const count = async (query: SQL) => (await db.all<{ n: number }>(query))[0]!.n;

  return {
    async list(): Promise<CouponListRow[]> {
      const rows = await db.all<Raw & { used: number }>(sql`SELECT ${COLUMNS}, (SELECT count(*) FROM coupon_uses u WHERE u.coupon_id = coupons.id AND u.released_at IS NULL) AS used
        FROM coupons WHERE organization_id = ${org} ORDER BY active DESC, code`);
      return rows.map((r) => ({ ...row(r), used: r.used }));
    },

    /**
     * Judges a typed code for this customer and order price: the one place the refusals are decided. `price` is `priceOrder`'s,
     * `today` the kitchen's date. The write repeats the limits (`couponUse`), so this is only the early, specific answer.
     */
    async check(code: string, customerId: string, price: { gross: number; discount: number; total: number }, capPct: number | null, today: string): Promise<CouponCheck> {
      const [found] = await db.all<Raw>(sql`SELECT ${COLUMNS} FROM coupons WHERE organization_id = ${org} AND code = ${code.trim().toUpperCase()}`);
      // A retired code is not told apart from one that never existed.
      if (!found || found.active !== 1) return { ok: false, code: "coupon_unknown" };
      const coupon = row(found);
      if (coupon.startsOn && coupon.startsOn > today) return { ok: false, code: "coupon_not_started" };
      if (coupon.endsOn && coupon.endsOn < today) return { ok: false, code: "coupon_expired" };
      if (coupon.firstOrderOnly && (await count(sql`SELECT count(*) AS n FROM orders WHERE organization_id = ${org} AND customer_id = ${customerId} AND status <> 'cancelled'`)) > 0) return { ok: false, code: "coupon_first_order" };
      if (coupon.perCustomer !== null && (await count(sql`SELECT count(*) AS n FROM coupon_uses WHERE coupon_id = ${coupon.id} AND customer_id = ${customerId} AND released_at IS NULL`)) >= coupon.perCustomer) return { ok: false, code: "coupon_used" };
      if (coupon.maxUses !== null && (await count(sql`SELECT count(*) AS n FROM coupon_uses WHERE coupon_id = ${coupon.id} AND released_at IS NULL`)) >= coupon.maxUses) return { ok: false, code: "coupon_limit" };
      const off = couponOff({ pct: coupon.pct, amount: coupon.amount, minOrder: coupon.minOrder }, price, capPct);
      if (!off.ok) return off.code === "coupon_minimum" ? { ok: false, code: off.code, minOrder: coupon.minOrder } : { ok: false, code: off.code };
      return { ok: true, coupon, off: off.off };
    },

    async save(input: SaveCouponInput, actor: Actor): Promise<CouponResult> {
      const [pct, amount] = [input.percent === undefined ? null : Math.round(input.percent * 100), input.amountAed === undefined ? null : Math.round(input.amountAed * 100)];
      const [startsOn, endsOn, active] = [input.startsOn ?? null, input.endsOn ?? null, input.active ? 1 : 0];
      const [maxUses, perCustomer, first, minOrder] = [input.maxUses ?? null, input.perCustomer ?? null, input.firstOrderOnly ? 1 : 0, Math.round(input.minOrderAed * 100)];
      const at = now();
      try {
        if (input.id) {
          const r = await db.run(sql`UPDATE coupons SET code = ${input.code}, pct = ${pct}, amount = ${amount}, min_order = ${minOrder}, starts_on = ${startsOn}, ends_on = ${endsOn},
            max_uses = ${maxUses}, per_customer = ${perCustomer}, first_order_only = ${first}, active = ${active}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${input.id} AND organization_id = ${org}`);
          return r.meta.changes ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
        }
        const id = newId("cpn");
        await db.run(sql`INSERT INTO coupons (id, created_at, created_by, updated_at, updated_by, organization_id, code, pct, amount, min_order, starts_on, ends_on, max_uses, per_customer, first_order_only, active)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.code}, ${pct}, ${amount}, ${minOrder}, ${startsOn}, ${endsOn}, ${maxUses}, ${perCustomer}, ${first}, ${active})`);
        return { ok: true, id };
      } catch (e) {
        // The (organization, code) unique index is the only thing here that can fail on the caller's input.
        for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (/UNIQUE constraint failed/i.test(x.message ?? "")) return { ok: false, code: "duplicate" };
        throw e;
      }
    },
  };
}

import { atomic, newId } from "@foundry/database";
import type { StripeNormalized } from "@foundry/payments/stripe";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { pageAt } from "../paging";
import type { PaymentListInput, PaymentTab, RecordPaymentInput, RefundInput } from "./schemas";
import { emailStmt } from "../notify/outbox";
import { coinSync } from "../coins/service";
import { startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import { couponSync } from "../coupons/service";

export const PAYMENT_PAGE = 25;

export type PaymentRow = {
  id: string;
  orderId: string;
  customerId: string;
  customerName: string;
  method: string;
  /** pending | expired | paid | cancelled; "expired" is a pending Stripe link past its expiry. */
  status: string;
  amountAed: number;
  refundedAed: number;
  paidAt: number | null;
  reference: string | null;
  note: string | null;
  checkoutUrl: string | null;
  expiresAt: number | null;
  createdAt: number;
};
export type PaymentDetail = PaymentRow & { planName: string | null };
export type OrderMoney = { totalAed: number; paidAed: number; outstandingAed: number; walletAed: number; payments: PaymentRow[] };
export type PaymentResult =
  | { ok: true; id: string; url?: string }
  | { ok: false; code: "invalid" | "not_found" | "overpay" | "nothing_owed" | "order_cancelled" | "too_much_refund" | "payment_changed" };

/** What the server needs from Stripe, injected so the service runs without the network in tests. */
export type CheckoutMaker = (p: { paymentId: string; amount: number; description: string; email: string | null }) => Promise<{ sessionId: string; url: string; expiresAt: number }>;
/** Resolves to everything Stripe has now refunded on the charge, when it says. */
export type StripeRefunder = (intentId: string, amount: number, idempotencyKey: string) => Promise<number | void>;

/** The right to charge an order's card, held by one request at a time. `intentId` is the attempt before this one. */
export type CardClaim = { ok: true; id: string; until: number; amount: number; description: string; intentId: string | null } | { ok: false; code: "not_found" | "order_cancelled" | "nothing_owed" | "busy" };
// Long enough for Stripe's webhook to report a charge whose answer never reached us.
const CARD_LOCK_MS = 5 * 60 * 1000;

type Raw = Record<string, string | number | null>;
const fils = (aed: number) => Math.round(aed * 100);

function tabWhere(tab: PaymentTab, now: number): SQL {
  switch (tab) {
    case "pending":
      return sql`p.status = 'pending' AND (p.expires_at IS NULL OR p.expires_at > ${now})`;
    case "paid":
      return sql`p.status = 'paid' AND p.refunded = 0`;
    case "refunded":
      return sql`p.refunded > 0`;
    default:
      return sql`1 = 1`;
  }
}

// The order's payment_status always follows its settled payments, so it is recomputed, never set by hand.
// Coins follow the status in the same batch.
export const recomputePaymentStatus = (org: string, orderId: string, at: number) => [sql`UPDATE orders SET payment_status = (
    SELECT CASE
      WHEN coalesce(sum(p.amount - p.refunded), 0) >= orders.total AND orders.total > 0 THEN 'paid'
      WHEN coalesce(sum(p.amount - p.refunded), 0) > 0 THEN 'partial'
      WHEN coalesce(sum(p.refunded), 0) > 0 THEN 'refunded'
      ELSE 'unpaid' END
    FROM payments p WHERE p.order_id = orders.id AND p.status = 'paid'), updated_at = ${at}
  WHERE id = ${orderId} AND organization_id = ${org}`, ...coinSync(org, orderId, at), ...couponSync(org, orderId, at)];

/** What an order still owes, in fils, as SQL, so a write can check it at the moment it lands. */
export const owedOf = (orderId: string) => sql`(SELECT o.total - (SELECT coalesce(sum(amount - refunded), 0) FROM payments WHERE order_id = o.id AND status = 'paid')
  FROM orders o WHERE o.id = ${orderId})`;

export function createPaymentService(db: CrmDb, org: string, now: () => number = Date.now) {
  const toRow = (r: Raw, at: number): PaymentRow => ({
    id: r.id as string,
    orderId: r.order_id as string,
    customerId: r.customer_id as string,
    customerName: r.customer_name as string,
    method: r.method as string,
    status: r.status === "pending" && r.expires_at !== null && (r.expires_at as number) <= at ? "expired" : (r.status as string),
    amountAed: (r.amount as number) / 100,
    refundedAed: (r.refunded as number) / 100,
    paidAt: r.paid_at as number | null,
    reference: r.reference as string | null,
    note: r.note as string | null,
    checkoutUrl: r.checkout_url as string | null,
    expiresAt: r.expires_at as number | null,
    createdAt: r.created_at as number,
  });

  const select = sql`SELECT p.*, c.name AS customer_name FROM payments p JOIN customers c ON c.id = p.customer_id`;

  const activity = (orderId: string, userId: string | null, type: string, data: Record<string, string | number | null>) =>
    sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
      VALUES (${newId("oac")}, ${now()}, ${userId}, ${org}, ${orderId}, ${type}, ${JSON.stringify(data)})`;

  const recompute = (orderId: string) => recomputePaymentStatus(org, orderId, now());
  const exists = async (query: SQL) => (await db.all(query)).length > 0;

  async function order(orderId: string) {
    const [o] = await db.all<{ id: string; customer_id: string; total: number; status: string; plan_name: string; email: string | null; paid: number }>(sql`
      SELECT o.id, o.customer_id, o.total, o.status, coalesce(pl.name, o.plan_key) AS plan_name, c.email,
        (SELECT coalesce(sum(amount - refunded), 0) FROM payments WHERE order_id = o.id AND status = 'paid') AS paid
      FROM orders o JOIN customers c ON c.id = o.customer_id
      LEFT JOIN plans pl ON pl.organization_id = o.organization_id AND pl.key = o.plan_key
      WHERE o.id = ${orderId} AND o.organization_id = ${org}`);
    return o ?? null;
  }

  return {
    async list(input: PaymentListInput): Promise<{ rows: PaymentRow[]; page: number; pages: number }> {
      const at = now();
      const like = input.q ? `%${input.q.toLowerCase()}%` : null;
      const where = sql`WHERE p.organization_id = ${org} AND ${tabWhere(input.tab, at)}
        ${input.method ? sql`AND p.method = ${input.method}` : sql``}
        ${like ? sql`AND (lower(c.name) LIKE ${like} OR p.order_id LIKE ${like} OR lower(p.reference) LIKE ${like})` : sql``}`;
      const read = (offset: number) => db.all<Raw>(sql`${select} ${where} ORDER BY p.created_at DESC LIMIT ${PAYMENT_PAGE} OFFSET ${offset}`);
      const asked = (input.page - 1) * PAYMENT_PAGE;
      const [[n], first] = await Promise.all([db.all<{ n: number }>(sql`SELECT count(*) AS n FROM payments p JOIN customers c ON c.id = p.customer_id ${where}`), read(asked)]);
      const { page, pages, offset } = pageAt(n!.n, input.page, PAYMENT_PAGE);
      // A page past the end falls back to the last one.
      const rows = offset === asked ? first : await read(offset);
      return { rows: rows.map((r) => toRow(r, at)), page, pages };
    },

    async get(id: string): Promise<PaymentDetail | null> {
      const [r] = await db.all<Raw>(sql`SELECT p.*, c.name AS customer_name, coalesce(pl.name, o.plan_key) AS plan_name
        FROM payments p JOIN customers c ON c.id = p.customer_id
        LEFT JOIN orders o ON o.id = p.order_id
        LEFT JOIN plans pl ON pl.organization_id = o.organization_id AND pl.key = o.plan_key
        WHERE p.id = ${id} AND p.organization_id = ${org}`);
      return r ? { ...toRow(r, now()), planName: r.plan_name as string | null } : null;
    },

    async forOrder(orderId: string): Promise<OrderMoney | null> {
      const o = await order(orderId);
      if (!o) return null;
      const at = now();
      const [rows, [w]] = await Promise.all([
        db.all<Raw>(sql`${select} WHERE p.order_id = ${orderId} AND p.organization_id = ${org} ORDER BY p.created_at DESC`),
        db.all<{ balance: number }>(sql`SELECT coalesce(sum(amount), 0) AS balance FROM wallet_entries WHERE customer_id = ${o.customer_id} AND organization_id = ${org}`),
      ]);
      return {
        totalAed: o.total / 100,
        paidAed: o.paid / 100,
        outstandingAed: Math.max(0, o.total - o.paid) / 100,
        walletAed: (w?.balance ?? 0) / 100,
        payments: rows.map((r) => toRow(r, at)),
      };
    },

    /** Any Stripe link still payable; Stripe cannot be disconnected or switched while one is out. */
    /** Staff's own payment reminder: at most one a day for an order, beside the automatic one. */
    async remind(orderId: string, actor: Actor): Promise<{ ok: true } | { ok: false; code: "not_found" | "nothing_owed" | "no_email" | "already_reminded" }> {
      const [o] = await db.all<{ total: number; status: string; customer_id: string; email: string | null; plan_name: string }>(
        sql`SELECT o.total, o.status, o.customer_id, c.email, coalesce(p.name, o.plan_key) AS plan_name FROM orders o JOIN customers c ON c.id = o.customer_id
          LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key WHERE o.id = ${orderId} AND o.organization_id = ${org}`,
      );
      if (!o || o.status === "cancelled") return { ok: false, code: "not_found" };
      const [owed] = await db.all<{ n: number }>(sql`SELECT ${owedOf(orderId)} AS n`);
      if (!owed || owed.n <= 0) return { ok: false, code: "nothing_owed" };
      if (!o.email) return { ok: false, code: "no_email" };
      const at = now();
      const today = toIso(startWindow(new Date(at), await createSettingsService(db, org, now).rules()).today);
      const key = `payment_reminder:manual:${orderId}:${today}`;
      const [sent] = await db.all(sql`SELECT 1 FROM relay_outbox WHERE idempotency_key = ${key}`);
      if (sent) return { ok: false, code: "already_reminded" };
      await atomic(db, () => [
        emailStmt({ org, event: "payment_reminder", key, customerId: o.customer_id, at, vars: { planName: o.plan_name, total: owed.n } }),
        activity(orderId, actor.userId, "payment_reminder", {}),
      ]);
      return { ok: true };
    },

    /** The Stripe page behind a link payment that has not been settled. */
    async openSession(paymentId: string): Promise<string | null> {
      const [p] = await db.all<{ session_id: string | null }>(sql`SELECT session_id FROM payments WHERE id = ${paymentId} AND organization_id = ${org} AND method = 'stripe' AND status <> 'paid'`);
      return p?.session_id ?? null;
    },

    async hasOpenStripe(): Promise<boolean> {
      const [r] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM payments
        WHERE organization_id = ${org} AND method = 'stripe' AND status = 'pending' AND (expires_at IS NULL OR expires_at > ${now()})`);
      return (r?.n ?? 0) > 0;
    },

    /** Cash, bank transfer or card terminal: money already in hand, so it is recorded as paid. */
    async record(input: RecordPaymentInput, actor: Actor): Promise<PaymentResult> {
      const o = await order(input.orderId);
      if (!o) return { ok: false, code: "not_found" };
      // Coins that came back took the discount with them, so money at the discounted total would give both.
      if (await exists(sql`SELECT 1 FROM coin_entries WHERE order_id = ${o.id} AND kind = 'spend_back'`)) return { ok: false, code: "order_cancelled" };
      const amount = fils(input.amountAed);
      if (amount > o.total - o.paid) return { ok: false, code: "overpay" };
      const id = newId("pay");
      const at = now();
      // The owed check sits inside the INSERT so two payments at once cannot both pass it.
      const made = sql`EXISTS (SELECT 1 FROM payments WHERE id = ${id})`;
      await atomic(db, () => [
        sql`INSERT INTO payments (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, customer_id, method, status, amount, paid_at, reference, note)
          SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${o.id}, ${o.customer_id}, ${input.method}, 'paid', ${amount}, ${at}, ${input.reference ?? null}, ${input.note ?? null}
          WHERE ${owedOf(o.id)} >= ${amount}`,
        sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
          SELECT ${newId("oac")}, ${at}, ${actor.userId}, ${org}, ${o.id}, 'payment', ${JSON.stringify({ method: input.method, amount })}
          WHERE ${made}`,
        ...recompute(o.id),
        emailStmt({ org, event: "payment_received", key: `payment_received:${id}`, customerId: o.customer_id, at, vars: { amount, planName: o.plan_name }, guard: made }),
      ]);
      return (await exists(sql`SELECT 1 FROM payments WHERE id = ${id}`)) ? { ok: true, id } : { ok: false, code: "overpay" };
    },

    /** Corrects the note of where money came from. Stripe's own references are not staff's to change. */
    async setReference(paymentId: string, reference: string | null, actor: Actor): Promise<{ ok: true } | { ok: false; code: "not_found" | "invalid" }> {
      const [p] = await db.all<{ order_id: string; method: string; reference: string | null }>(
        sql`SELECT order_id, method, reference FROM payments WHERE id = ${paymentId} AND organization_id = ${org}`,
      );
      if (!p) return { ok: false, code: "not_found" };
      if (p.method === "stripe") return { ok: false, code: "invalid" };
      if (p.reference === reference) return { ok: true };
      const at = now();
      await atomic(db, () => [
        sql`UPDATE payments SET reference = ${reference}, updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${paymentId} AND organization_id = ${org}`,
        sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
          SELECT ${newId("oac")}, ${at}, ${actor.userId}, ${org}, ${p.order_id}, 'reference_changed', ${JSON.stringify({ reference })}`,
      ]);
      return { ok: true };
    },

    /** A Stripe Checkout link for what is still owed. An open link is reused rather than doubled. */
    async stripeLink(orderId: string, actor: Actor, checkout: CheckoutMaker): Promise<PaymentResult> {
      const o = await order(orderId);
      if (!o) return { ok: false, code: "not_found" };
      if (o.status === "cancelled") return { ok: false, code: "order_cancelled" };
      const owed = o.total - o.paid;
      if (owed <= 0) return { ok: false, code: "nothing_owed" };
      const [open] = await db.all<{ id: string; checkout_url: string }>(sql`SELECT id, checkout_url FROM payments
        WHERE order_id = ${orderId} AND organization_id = ${org} AND method = 'stripe' AND status = 'pending' AND checkout_url IS NOT NULL AND amount = ${owed} AND expires_at > ${now()}`);
      if (open) return { ok: true, id: open.id, url: open.checkout_url };

      const id = newId("pay");
      const session = await checkout({ paymentId: id, amount: owed, description: `${o.plan_name} · order ${o.id}`, email: o.email });
      const at = now();
      await atomic(db, () => [
        sql`INSERT INTO payments (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, customer_id, method, status, amount, session_id, checkout_url, expires_at)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${o.id}, ${o.customer_id}, 'stripe', 'pending', ${owed}, ${session.sessionId}, ${session.url}, ${session.expiresAt})`,
        activity(o.id, actor.userId, "payment_link", { amount: owed }),
      ]);
      return { ok: true, id, url: session.url };
    },

    /**
     * Claims the order's one card-popup payment. The row has no Stripe page (session_id is null) and its
     * expires_at is the lock, so two clicks or two tabs cannot both charge.
     */
    async claimCard(orderId: string, userId: string): Promise<CardClaim> {
      const o = await order(orderId);
      if (!o) return { ok: false, code: "not_found" };
      if (o.status === "cancelled") return { ok: false, code: "order_cancelled" };
      if (o.total - o.paid <= 0) return { ok: false, code: "nothing_owed" };
      const at = now();
      const until = at + CARD_LOCK_MS;
      const waiting = sql`order_id = ${orderId} AND organization_id = ${org} AND method = 'stripe' AND status = 'pending' AND session_id IS NULL`;
      await db.run(sql`INSERT INTO payments (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, customer_id, method, status, amount, expires_at)
        SELECT ${newId("pay")}, ${at}, ${userId}, ${at}, ${userId}, ${org}, ${o.id}, ${o.customer_id}, 'stripe', 'pending', ${o.total - o.paid}, ${at}
        WHERE NOT EXISTS (SELECT 1 FROM payments WHERE ${waiting})`);
      const [p] = await db.all<{ id: string; amount: number; intent_id: string | null }>(sql`UPDATE payments SET amount = ${owedOf(orderId)}, expires_at = ${until}, updated_at = ${at}, updated_by = ${userId}
        WHERE ${waiting} AND expires_at <= ${at} AND ${owedOf(orderId)} > 0 RETURNING id, amount, intent_id`);
      return p ? { ok: true, id: p.id, until, amount: p.amount, description: `${o.plan_name} · order ${o.id}`, intentId: p.intent_id } : { ok: false, code: "busy" };
    },

    /** Ends a claim and remembers the attempt, so the next one can check it first. A row the webhook has already paid is left alone. */
    async releaseCard(claim: { id: string; until: number }, intentId: string | null): Promise<void> {
      const at = now();
      await db.run(sql`UPDATE payments SET expires_at = ${at}, intent_id = ${intentId}, updated_at = ${at}
        WHERE id = ${claim.id} AND organization_id = ${org} AND status = 'pending' AND expires_at = ${claim.until}`);
    },

    /** The newest card-popup payment that reached Stripe. */
    async lastCard(orderId: string): Promise<{ id: string; intentId: string; paid: boolean } | null> {
      const [p] = await db.all<{ id: string; intent_id: string; status: string }>(sql`SELECT id, intent_id, status FROM payments
        WHERE order_id = ${orderId} AND organization_id = ${org} AND method = 'stripe' AND session_id IS NULL AND intent_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1`);
      return p ? { id: p.id, intentId: p.intent_id, paid: p.status === "paid" } : null;
    },

    /** Stripe pages for the order that can still be paid. */
    openLinks: (orderId: string) =>
      db.all<{ id: string; sessionId: string }>(sql`SELECT id, session_id AS "sessionId" FROM payments
        WHERE order_id = ${orderId} AND organization_id = ${org} AND method = 'stripe' AND status = 'pending' AND session_id IS NOT NULL AND expires_at > ${now()}`),

    async cancel(paymentId: string, actor: Pick<Actor, "userId">, expire?: (sessionId: string) => Promise<void>): Promise<PaymentResult> {
      const [p] = await db.all<Raw>(sql`SELECT id, order_id, session_id FROM payments WHERE id = ${paymentId} AND organization_id = ${org} AND status = 'pending' AND session_id IS NOT NULL`);
      if (!p) return { ok: false, code: "not_found" };
      if (p.session_id && expire) await expire(p.session_id as string);
      await atomic(db, () => [
        sql`UPDATE payments SET status = 'cancelled', updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${paymentId} AND status = 'pending'`,
        activity(p.order_id as string, actor.userId, "payment_cancelled", {}),
      ]);
      return { ok: true, id: paymentId };
    },

    /** Stripe refunds go through Stripe first; the webhook later confirms the same figure. */
    async refund(input: RefundInput, actor: Actor, stripeRefund?: StripeRefunder): Promise<PaymentResult> {
      const [p] = await db.all<Raw>(sql`SELECT id, order_id, customer_id, method, amount, refunded, intent_id FROM payments WHERE id = ${input.id} AND organization_id = ${org} AND status = 'paid'`);
      if (!p) return { ok: false, code: "not_found" };
      const amount = fils(input.amountAed);
      const done = p.refunded as number;
      let total = done + amount;
      if (total > (p.amount as number)) return { ok: false, code: "too_much_refund" };
      const stripe = p.method === "stripe";
      if (stripe) {
        if (!p.intent_id || !stripeRefund) return { ok: false, code: "invalid" };
        // Same payment + same running total = same refund, so a double-click is not refunded twice.
        // Another refund may have landed since the read, so Stripe's own total counts when it is higher.
        const charged = await stripeRefund(p.intent_id as string, amount, `refund:${p.id}:${total}`);
        total = Math.max(charged ?? 0, total);
      }
      const at = now();
      // A double-clicked Stripe refund is one refund at Stripe, so it gets one id and is logged once.
      const logId = stripe ? `oac_refund_${p.id}_${total}` : newId("oac");
      // Cash, transfer, card and wallet money moves on this write, so it only lands if nothing was refunded since the read.
      // Stripe has already moved it, so it is always recorded; its webhook may have got here first, hence max().
      const unchanged = stripe ? sql`1 = 1` : sql`EXISTS (SELECT 1 FROM payments WHERE id = ${p.id} AND refunded = ${done})`;
      await atomic(db, () => [
        sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
          SELECT ${logId}, ${at}, ${actor.userId}, ${org}, ${p.order_id}, 'refund', ${JSON.stringify({ amount, method: p.method, note: input.note ?? null })}
          WHERE ${unchanged} ON CONFLICT (id) DO NOTHING`,
        emailStmt({ org, event: "refund_issued", key: `refund_issued:${p.id}:${total}`, customerId: p.customer_id as string, at, vars: { amount, toWallet: p.method === "wallet" }, guard: unchanged }),
        // A wallet payment is refunded back into the wallet it came from.
        ...(p.method === "wallet"
          ? [sql`INSERT INTO wallet_entries (id, created_at, created_by, organization_id, customer_id, amount, type, order_id, payment_id, note)
              SELECT ${newId("wal")}, ${at}, ${actor.userId}, ${org}, ${p.customer_id}, ${amount}, 'refund', ${p.order_id}, ${p.id}, ${input.note ?? null}
              WHERE ${unchanged}`]
          : []),
        // Last, so the statements above still see the figure that was read.
        sql`UPDATE payments SET refunded = max(refunded, ${total}), updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${p.id} AND ${stripe ? sql`1 = 1` : sql`refunded = ${done}`}`,
        ...recompute(p.order_id as string),
      ]);
      return (await exists(sql`SELECT 1 FROM order_activity WHERE id = ${logId}`)) ? { ok: true, id: p.id as string } : { ok: false, code: "payment_changed" };
    },

    /** Applies one verified Stripe event. Returns "duplicate" for an event already applied. */
    async applyStripe(e: StripeNormalized): Promise<"applied" | "duplicate" | "ignored"> {
      const [seen] = await db.all(sql`SELECT 1 FROM stripe_events WHERE event_id = ${e.eventId}`);
      if (seen) return "duplicate";
      const at = now();
      const mark = sql`INSERT INTO stripe_events (id, created_at, organization_id, event_id, type) VALUES (${newId("sev")}, ${at}, ${org}, ${e.eventId}, ${e.kind})`;

      if (e.kind === "paid" && e.paymentRef) {
        const [p] = await db.all<Raw>(sql`SELECT p.id, p.order_id, p.customer_id, p.status, p.intent_id, coalesce(pl.name, o.plan_key) AS plan_name FROM payments p JOIN orders o ON o.id = p.order_id
          LEFT JOIN plans pl ON pl.organization_id = o.organization_id AND pl.key = o.plan_key
          WHERE p.id = ${e.paymentRef} AND p.organization_id = ${org} AND p.method = 'stripe'`);
        if (!p) return "ignored";
        // The card popup and the webhook both report the same charge, each under its own event id.
        if (p.status === "paid" && p.intent_id === e.piId) {
          await db.run(mark);
          return "duplicate";
        }
        // A cancelled or expired link can still be paid if the customer had it open; the money is real, so it counts.
        await atomic(db, () => [
          mark,
          sql`UPDATE payments SET status = 'paid', amount = ${e.amountCents}, paid_at = ${at}, intent_id = ${e.piId}, updated_at = ${at} WHERE id = ${p.id}`,
          // One id per charge: both reports can pass the check above at the same moment.
          sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
            VALUES (${`oac_paid_${e.piId}`}, ${at}, ${null}, ${org}, ${p.order_id}, 'payment', ${JSON.stringify({ method: "stripe", amount: e.amountCents })}) ON CONFLICT (id) DO NOTHING`,
          ...recompute(p.order_id as string),
          emailStmt({ org, event: "payment_received", key: `payment_received:${p.id}`, customerId: p.customer_id as string, at, vars: { amount: e.amountCents, planName: p.plan_name as string } }),
        ]);
        return "applied";
      }
      if (e.kind === "refunded" || e.kind === "disputed") {
        const [p] = await db.all<Raw>(sql`SELECT id, order_id, customer_id, refunded FROM payments WHERE intent_id = ${e.piId} AND organization_id = ${org}`);
        if (!p) return "ignored";
        await atomic(db, () => [
          mark,
          ...(e.kind === "refunded"
            ? [
                // max(): events can arrive late or out of order, and the figure is a running total.
                sql`UPDATE payments SET refunded = max(refunded, ${e.amountRefundedCents}), updated_at = ${at} WHERE id = ${p.id}`,
                activity(p.order_id as string, null, "stripe_refund", { refunded: e.amountRefundedCents }),
                ...recompute(p.order_id as string),
                // A refund staff made here was already told; this one is whatever Stripe has on top.
                ...(e.amountRefundedCents > (p.refunded as number)
                  ? [emailStmt({ org, event: "refund_issued", key: `refund_issued:${p.id}:${e.amountRefundedCents}`, customerId: p.customer_id as string, at, vars: { amount: e.amountRefundedCents - (p.refunded as number), toWallet: false } })]
                  : []),
              ]
            : [activity(p.order_id as string, null, "dispute", { amount: e.amountCents, reason: e.reason })]),
        ]);
        return "applied";
      }
      await db.run(mark);
      return "ignored";
    },
  };
}

import { makePublicId } from "@foundry/database";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { payments } from "@/db/d1/schema";
import { acquireLease, releaseLease, renewLease } from "@/lib/runtime/lease.d1";
import { inStatuses, PAID } from "@/lib/payments/status";

const newLedgerId = makePublicId("led");
const newActivityId = makePublicId("oac");
const newEffectId = makePublicId("pfx");

type D1Stmt = { bind(...v: unknown[]): D1Stmt };
type D1Like = { prepare(q: string): D1Stmt; batch(s: D1Stmt[]): Promise<{ results: unknown[] }[]> };

export type CaptureResult = { won: boolean; orderId: string; userId: string };

/**
 * Money arrived: credit the ledger, flip the payment to paid, log the verification. One atomic batch whose every statement
 * carries the same guard (the payment is still settleable), so exactly one caller wins and a loser writes nothing.
 * A provider-confirmed charge settles even a staff-rejected row; a manual verify must not.
 */
export async function capturePayment(
  db: Db,
  paymentId: string,
  opts: { actorId?: string | null; providerEventId?: string | null; fromProvider?: boolean } = {},
): Promise<CaptureResult> {
  const [pay] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!pay) throw new NotFoundError("Payment not found");
  if (inStatuses(PAID, pay.status)) return { won: false, orderId: pay.orderId, userId: "" };
  if (pay.method === "stripe" && !opts.fromProvider) throw new ValidationError("Card payments settle automatically");
  const ok = pay.status === "awaiting_payment" || pay.status === "pending_verification" || (opts.fromProvider && pay.status === "rejected");
  if (!ok) throw new ValidationError(`Payment cannot be verified from status ${pay.status}`);
  const order = (await db.all<{ user_id: string | null; organization_id: string | null }>(sql`SELECT user_id, organization_id FROM orders WHERE id = ${pay.orderId}`))[0];
  if (!order?.user_id) throw new NotFoundError("Order not found");

  const now = Date.now();
  const fromProvider = opts.fromProvider ? 1 : 0;
  const settleable = `EXISTS (SELECT 1 FROM payments WHERE id = ?1 AND (status IN ('awaiting_payment','pending_verification') OR (?2 = 1 AND status = 'rejected')))`;
  const surcharge = pay.surchargeAmount ?? "0.00";
  const note = `${pay.method} · ${pay.amount}`;
  const d1 = (db as unknown as { $client: D1Like }).$client;
  const [, flipped] = await d1.batch([
    d1.prepare(`
      INSERT INTO ledger_entries (id, created_at, user_id, order_id, payment_id, direction, type, amount, memo, provider_event_id, organization_id)
      SELECT ?3, ?4, ?5, order_id, id, 'credit', 'payment', amount + surcharge_amount, ?6, ?7, ?8
      FROM payments WHERE id = ?1 AND ${settleable}`)
      .bind(paymentId, fromProvider, newLedgerId(), now, order.user_id, Number(surcharge) > 0 ? `incl. card surcharge ${surcharge}` : null, opts.providerEventId ?? null, order.organization_id),
    d1.prepare(`UPDATE payments SET status = 'paid', captured_at = ?3 WHERE id = ?1 AND ${settleable} RETURNING id`).bind(paymentId, fromProvider, now),
    d1.prepare(`
      INSERT INTO order_activities (id, created_at, order_id, type, note, created_by, organization_id)
      SELECT ?3, ?4, ?5, 'payment_verified', ?6, ?7, ?8
      WHERE EXISTS (SELECT 1 FROM ledger_entries WHERE payment_id = ?1 AND type = 'payment')
        AND NOT EXISTS (SELECT 1 FROM order_activities WHERE order_id = ?5 AND type = 'payment_verified' AND note = ?6)`)
      .bind(paymentId, fromProvider, newActivityId(), now, pay.orderId, note, opts.actorId ?? null, order.organization_id),
    // Proof this batch captured the payment: the repair sweeps and the add-on resume only touch payments that carry it, so a payment paid before
    // D1 (imported) or recorded by staff, which never ran these steps, is never mistaken for one whose steps were lost.
    d1.prepare(`
      INSERT INTO payment_effects (id, payment_id, step, done_at)
      SELECT ?3, ?1, ?4, ?2 WHERE EXISTS (SELECT 1 FROM payments WHERE id = ?1 AND status = 'paid' AND captured_at = ?2)
      ON CONFLICT (payment_id, step) DO NOTHING`)
      .bind(paymentId, now, newEffectId(), CAPTURED_MARKER),
  ]);
  return { won: (flipped!.results as unknown[]).length > 0, orderId: pay.orderId, userId: order.user_id };
}

const LEASE_MS = 120_000;

/** Written inside the capture batch (readMarker prefix "captured"). */
export const CAPTURED_MARKER = "captured:d1";
export const capturedByD1 = async (db: Db, paymentId: string): Promise<boolean> => (await readMarker(db, paymentId, "captured")) != null;

export type SettleStep = { name: string; run: () => Promise<void> };

/**
 * Runs a captured payment's follow-on steps (coupons, coins, start the order, notices, awards) in order. A lease keeps one
 * runner per payment; a done-marker per step means a crash resumes at the step that failed, and a step that already ran is
 * never run again. Steps still have to be safe to repeat, because the crash window sits between a step and its marker, and a step that
 * moves value must carry its own idempotency key. The lease is renewed and the payment re-read before each step: a refund or a lost lease stops the run.
 * Returns true when every step is done.
 */
export async function runSettleSteps(db: Db, paymentId: string, steps: readonly SettleStep[]): Promise<boolean> {
  const key = `settle:${paymentId}`;
  const holder = crypto.randomUUID();
  if (!(await acquireLease(key, holder, LEASE_MS))) return false;
  try {
    const done = new Set((await db.all<{ step: string }>(sql`SELECT step FROM payment_effects WHERE payment_id = ${paymentId}`)).map((r) => r.step));
    for (const s of steps) {
      if (done.has(s.name)) continue;
      // A refund that lands mid-run must stop the grants that follow, and a lease that lapsed means another runner may own the payment now.
      if (!(await renewLease(key, holder, LEASE_MS))) return false;
      const [now] = await db.all<{ status: string }>(sql`SELECT status FROM payments WHERE id = ${paymentId}`);
      if (now?.status !== "paid") return false;
      await s.run();
      await db.run(sql`INSERT INTO payment_effects (id, payment_id, step, done_at) VALUES (${newEffectId()}, ${paymentId}, ${s.name}, ${Date.now()}) ON CONFLICT (payment_id, step) DO NOTHING`);
    }
    return true;
  } finally {
    await releaseLease(key, holder).catch(() => {});
  }
}

/** Paid payments whose steps are not all done: the repair sweep re-runs these (capture succeeded, the worker died before the steps finished). */
export async function paymentsMissingEffects(db: Db, stepNames: readonly string[], olderThanMs = 60_000): Promise<string[]> {
  const cut = Date.now() - olderThanMs;
  const rows = await db.all<{ id: string }>(sql`
    SELECT p.id FROM payments p
    WHERE p.status = 'paid' AND p.captured_at IS NOT NULL AND p.captured_at < ${cut} AND p.addon_request IS NULL
      AND EXISTS (SELECT 1 FROM payment_effects c WHERE c.payment_id = p.id AND c.step = ${CAPTURED_MARKER})
      AND (SELECT count(*) FROM payment_effects e WHERE e.payment_id = p.id AND e.step IN (${sql.join(stepNames.map((n) => sql`${n}`), sql`, `)})) < ${stepNames.length}
    LIMIT 200`);
  return rows.map((r) => r.id);
}

export type GatedWrite = { sql: string; params: unknown[] };

/**
 * Exactly-once atomic apply keyed by (payment, step). The first statement claims a marker row; every write after it is gated on
 * that exact marker id existing, so the whole batch lands or none of it does, and a replay finds the marker and writes nothing.
 * `gate` is a SQL fragment (use it in WHERE) bound to the marker id as the LAST parameter of each write: write statements
 * must end their params with `markerId` and contain `${gate}`. Returns true when this call applied.
 */
export async function applyOnce(db: Db, paymentId: string, step: string, writes: (markerId: string) => GatedWrite[], exclusivePrefix?: string): Promise<boolean> {
  const d1 = (db as unknown as { $client: { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<{ results: unknown[] }[]> } }).$client;
  const markerId = newEffectId();
  const stmts = [
    // With an exclusive prefix only one marker of that family can ever exist for the payment, whatever its value.
    d1.prepare(`INSERT INTO payment_effects (id, payment_id, step, done_at) SELECT ?1, ?2, ?3, ?4 WHERE (?5 IS NULL OR NOT EXISTS (SELECT 1 FROM payment_effects WHERE payment_id = ?2 AND step LIKE ?5 || '%')) ON CONFLICT (payment_id, step) DO NOTHING RETURNING id`).bind(markerId, paymentId, step, Date.now(), exclusivePrefix ?? null),
    ...writes(markerId).map((w) => d1.prepare(w.sql).bind(...w.params)),
  ];
  const [claim] = await d1.batch(stmts);
  return (claim!.results as unknown[]).length > 0;
}

/** The marker a step wrote, e.g. its decision, or null. Steps record decisions as `<prefix>:<value>` rows. */
export async function readMarker(db: Db, paymentId: string, prefix: string): Promise<string | null> {
  const [row] = await db.all<{ step: string }>(sql`SELECT step FROM payment_effects WHERE payment_id = ${paymentId} AND step LIKE ${`${prefix}:%`} LIMIT 1`);
  return row ? row.step.slice(prefix.length + 1) : null;
}

import { sql } from "drizzle-orm";
import { NotFoundError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { OrderBusyError, withOrderLock } from "./order-lock.d1";
import { applyOnce, CAPTURED_MARKER, capturePayment, readMarker, runSettleSteps, type GatedWrite } from "@/lib/payments/settle.d1";

export type AddonDecision =
  /** Money recorded, nothing applied, staff must refund (void link, order not running, no receipt, bad selection). */
  | { kind: "not_applied"; why: string }
  /** Nothing can be applied; refund the whole charge to the card. */
  | { kind: "refund_all"; why: string; cents: number }
  /** Apply to `open` tiffins. `writes` are gated SQL writes (order total, snapshot, order_addons rows, notes); `refundCents` is the difference. */
  | { kind: "apply"; writes: (gate: string) => GatedWrite[]; refundCents: number; note: string | null };

export type AddonDeps = {
  /** Reads the order and request, prices them against the tiffins open now, and says what to do. Pure of writes. */
  decide(db: Db, payment: { id: string; orderId: string; expiresAt: number | null; addonRequest: unknown }): Promise<AddonDecision>;
  /** Asks Stripe to refund (idempotent by amount); the webhook books the ledger. */
  refund(paymentId: string, cents: number, reason: string): Promise<void>;
  /** Staff alert, one per key. */
  flag(db: Db, orderId: string, text: string, key: string): Promise<void>;
};

const VOID_EXPIRY = 0;
const DECIDE_ATTEMPTS = 3;
const isOverflow = (e: unknown) => /overflow/i.test(String((e as Error)?.message ?? e)) || /overflow/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ""));

/**
 * Stripe confirmed an add-on payment. Capture is atomic (one winner). Then, once per payment: decide, apply atomically with the
 * decision recorded in the same batch, and finally ask Stripe for any refund. Every stage is resumable: the decision marker says
 * what was decided, so a retry after a crash never decides again, never applies twice, and re-asks Stripe only with the same key.
 */
export async function settleAddonPayment(db: Db, paymentId: string, deps: AddonDeps, opts: { providerEventId: string | null }): Promise<"applied" | "not_applied" | "already_paid"> {
  const [pay] = await db.all<{ id: string; order_id: string; status: string; expires_at: number | null; addon_request: string | null }>(sql`SELECT id, order_id, status, expires_at, addon_request FROM payments WHERE id = ${paymentId}`);
  if (!pay?.addon_request) throw new NotFoundError(`Add-on payment not found: ${paymentId}`);
  const cap = await capturePayment(db, paymentId, { fromProvider: true, providerEventId: opts.providerEventId });
  // Lost the capture on a payment that is not paid (refunded or rejected): nothing to do. Lost it on a paid one: resume, steps are marked.
  if (!cap.won && pay.status !== "paid" && (await readMarker(db, paymentId, "decision")) == null) {
    const [now] = await db.all<{ status: string }>(sql`SELECT status FROM payments WHERE id = ${paymentId}`);
    if (now?.status !== "paid") return "already_paid";
  }

  const decideAndApply = () => withOrderLock(pay.order_id, async () => {
    if (await readMarker(db, paymentId, "decision")) return;
    const payment = { id: pay.id, orderId: pay.order_id, expiresAt: pay.expires_at, addonRequest: JSON.parse(pay.addon_request!) };
    const d = pay.expires_at === VOID_EXPIRY ? ({ kind: "not_applied", why: "cancelled link" } as AddonDecision) : await deps.decide(db, payment);
    if (d.kind === "apply") {
      await applyOnce(db, paymentId, `decision:applied:${d.refundCents}`, (marker) => [
        ...d.writes(marker).map((w) => ({ sql: w.sql, params: w.params })),
        ...(d.note ? [{ sql: `INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ?1, ?2, ?3, 'note', ?4 WHERE EXISTS (SELECT 1 FROM payment_effects WHERE id = ?5)`, params: [`oac_${crypto.randomUUID().slice(0, 12)}`, Date.now(), pay.order_id, d.note, marker] }] : []),
      ], "decision:");
    } else {
      const text = d.kind === "refund_all" ? `Add-ons not applied (${d.why}); refunding the card` : `Add-ons paid but not applied (${d.why}) — refund needed`;
      const cents = d.kind === "refund_all" ? d.cents : 0;
      await applyOnce(db, paymentId, `decision:${d.kind}:${cents}`, (marker) => [
        { sql: `INSERT INTO order_activities (id, created_at, order_id, type, note) SELECT ?1, ?2, ?3, 'note', ?4 WHERE EXISTS (SELECT 1 FROM payment_effects WHERE id = ?5)`, params: [`oac_${crypto.randomUUID().slice(0, 12)}`, Date.now(), pay.order_id, text, marker] },
      ], "decision:");
    }
  });

  const finished = await runSettleSteps(db, paymentId, [
    {
      name: "addon_decide",
      run: async () => {
        if (await readMarker(db, paymentId, "decision")) return;
        // Decide and apply under the order's lease, the one every other writer of the order's money takes: the decision is made from the
        // state it is written against. A busy lease or a state-guard abort (the order moved after it was read) just decides again; if it
        // keeps failing the step stays undone for the repair sweep (addonPaymentsToResume) and staff are told the money is waiting.
        for (let attempt = 1; ; attempt++) {
          try {
            await decideAndApply();
            return;
          } catch (e) {
            if (!(e instanceof OrderBusyError || isOverflow(e))) throw e;
            if (attempt >= DECIDE_ATTEMPTS) {
              await deps.flag(db, pay.order_id, "Add-on payment received but not applied yet; it will retry, check it if it stays this way", `addon_decide_stuck:${paymentId}`).catch(() => {});
              throw e;
            }
          }
        }
      },
    },
    {
      // Its own step so a crash after the decision never loses the alert; the dedupe key makes a repeat safe.
      name: "addon_flag",
      run: async () => {
        const decision = await readMarker(db, paymentId, "decision");
        if (decision?.startsWith("not_applied")) await deps.flag(db, pay.order_id, "Add-ons paid but not applied — refund needed", `addon_not_applied:${paymentId}`);
      },
    },
    {
      name: "addon_refund",
      run: async () => {
        const decision = await readMarker(db, paymentId, "decision");
        const cents = Number(decision?.split(":")[1] ?? 0);
        if (cents > 0) await deps.refund(paymentId, cents, "Add-ons could not all be applied");
      },
    },
  ]);
  const decision = (await readMarker(db, paymentId, "decision")) ?? "";
  if (!cap.won && finished && decision) return "already_paid";
  return decision.startsWith("applied") ? "applied" : "not_applied";
}

/**
 * Captured add-on payments whose steps are not all done (the worker died, or the order stayed busy): the repair sweep calls
 * settleAddonPayment again for each, and its markers make that safe. The ordinary sweep skips add-on payments on purpose.
 */
export async function addonPaymentsToResume(db: Db, olderThanMs = 60_000): Promise<string[]> {
  const cut = Date.now() - olderThanMs;
  const rows = await db.all<{ id: string }>(sql`
    SELECT p.id FROM payments p
    WHERE p.status = 'paid' AND p.captured_at IS NOT NULL AND p.captured_at < ${cut} AND p.addon_request IS NOT NULL AND p.method = 'stripe'
      AND EXISTS (SELECT 1 FROM payment_effects c WHERE c.payment_id = p.id AND c.step = ${CAPTURED_MARKER})
      AND (SELECT count(*) FROM payment_effects e WHERE e.payment_id = p.id AND e.step IN ('addon_decide', 'addon_flag', 'addon_refund')) < 3
    LIMIT 200`);
  return rows.map((r) => r.id);
}

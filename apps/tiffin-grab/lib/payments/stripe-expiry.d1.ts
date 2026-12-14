// D1 sibling of stripe-expiry.ts. Stripe is injected (`StripeIntents`) so the file loads without the PG-bound settings behind stripeRuntime.
// The charge lock is a lease (payment-stripe.d1 withChargeLock), so "mid-charge" is a live lease row, read without taking it: the PG version
// took and dropped an advisory lock inside a transaction just to learn the same thing.
import { createLogger } from "@foundry/commons/logger";
import { and, eq, isNull, like, not } from "drizzle-orm";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { WP_PREFIX } from "@/lib/orders/wordpress-import";
import { UNPAID } from "@/lib/payments/status";

const log = createLogger("stripe-expiry");

export type StripeIntents = { retrieve(id: string): Promise<{ status: string }>; cancel(id: string): Promise<unknown> };
export type IntentState = "none" | "open" | "in_flight";

/** "none": no intent to worry about. "open": unpaid, so safe to cancel. "in_flight": money may be moving or has moved (or we can't tell). */
export async function intentState(stripe: StripeIntents | null, piId: string): Promise<IntentState> {
  if (!stripe) return "in_flight";
  let st: string;
  try {
    st = (await stripe.retrieve(piId)).status;
  } catch (e) {
    log.error({ piId, err: e }, "could not read stripe intent");
    return "in_flight";
  }
  if (st === "canceled") return "none";
  return st === "requires_payment_method" || st === "requires_confirmation" || st === "requires_action" ? "open" : "in_flight";
}

/** Cancels a PaymentIntent that can still be paid. "in_flight" means money may be moving or has moved: leave the order alone. */
export async function cancelOpenIntent(stripe: StripeIntents | null, piId: string): Promise<"cancelled" | "in_flight" | "none"> {
  const st = await intentState(stripe, piId);
  if (st !== "open") return st;
  try {
    await stripe!.cancel(piId);
  } catch (e) {
    log.error({ piId, err: e }, "could not cancel stripe intent");
    return "in_flight";
  }
  return "cancelled";
}

/**
 * True when one of the customer's unpaid card payments is mid-charge (charge lease live) or has an intent that can no longer be cancelled.
 * `userId` is the signed-in customer's own id: the question is only ever asked about oneself.
 */
export async function hasChargeInFlight(db: Db, stripe: StripeIntents | null, userId: string): Promise<boolean> {
  const rows = await db.select({ id: s.payments.id, providerRef: s.payments.providerRef })
    .from(s.orders).innerJoin(s.payments, eq(s.payments.orderId, s.orders.id))
    .where(and(
      eq(s.orders.userId, userId), eq(s.orders.status, "pending"), not(like(s.orders.deploymentId, `${WP_PREFIX}%`)),
      eq(s.payments.method, "stripe"), isNull(s.payments.addonRequest),
      sql`${s.payments.status} in (${sql.join(UNPAID.map((x) => sql`${x}`), sql`, `)})`,
    ));
  for (const r of rows) {
    const [lease] = await db.all<{ held: number }>(sql`SELECT 1 AS held FROM runtime_leases WHERE key = ${`stripe-charge:${r.id}`} AND holder IS NOT NULL AND expires_at >= cast(unixepoch('subsec') * 1000 as integer)`);
    if (lease) return true;
    if (r.providerRef && (await intentState(stripe, r.providerRef)) === "in_flight") return true;
  }
  return false;
}

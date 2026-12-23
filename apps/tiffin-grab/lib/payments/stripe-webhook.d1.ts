import { and, eq, isNull, sql } from "drizzle-orm";
import { createLogger } from "@foundry/commons/logger";
import { ValidationError } from "@foundry/commons";
import { getWebhookSecret, normalizeEvent, parseStripeEvent, type StripeNormalized } from "@foundry/payments/stripe";
import type Stripe from "stripe";
import { db } from "@/db/d1/client";
import { orders, stripeEvents } from "@/db/d1/schema";
import { noVisibleOrgs, sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { stripeDeps, stripeRuntime } from "./stripe.d1";
import { findStripePayment, recordStripeDispute, recordStripeFailure, recordStripeRefund, settleStripePayment } from "./payment-stripe.d1";

const log = createLogger("stripe-webhook");

async function dispatch(n: StripeNormalized): Promise<string | null> {
  switch (n.kind) {
    case "paid": {
      const outcome = await settleStripePayment({ paymentRef: n.paymentRef, piId: n.piId }, "webhook", n.eventId);
      return outcome === "paid" || outcome === "already_paid" ? null : outcome;
    }
    case "failed": await recordStripeFailure(n); return null;
    case "refunded": await recordStripeRefund(n); return null;
    case "disputed": await recordStripeDispute(n); return null;
    case "ignored": return null;
  }
}

const loadEvent = async (eventId: string) => (await db.select().from(stripeEvents).where(eq(stripeEvents.eventId, eventId)).limit(1))[0];
const normalized = (payload: unknown) => normalizeEvent(payload as Stripe.Event);
const paymentOf = async (n: StripeNormalized) =>
  n.kind === "ignored" ? null : findStripePayment({ paymentRef: "paymentRef" in n ? n.paymentRef : null, piId: n.piId });
const unprocessed = (eventId: string) => and(eq(stripeEvents.eventId, eventId), isNull(stripeEvents.processedAt));

/** System path (webhook delivery). Staff go through reprocessStripeEvent. */
export async function processStripeEvent(eventId: string): Promise<void> {
  const row = await loadEvent(eventId);
  if (!row || row.processedAt) return;
  const n = normalized(row.payload);
  try {
    const outcome = await dispatch(n);
    const pay = await paymentOf(n);
    await db.update(stripeEvents).set({ processedAt: Date.now(), error: outcome, paymentId: pay?.id ?? null }).where(unprocessed(eventId));
  } catch (e) {
    await db.update(stripeEvents).set({ error: (e as Error).message.slice(0, 500) }).where(unprocessed(eventId));
    throw e;
  }
}

/** Staff "Reprocess". An event with no payment belongs to no client, so only an unscoped viewer may run it. */
export async function reprocessStripeEvent(eventId: string, visible: Visible): Promise<void> {
  const notFound = () => new ValidationError("Event not found");
  const row = noVisibleOrgs(visible) ? undefined : await loadEvent(eventId);
  if (!row) throw notFound();
  if (visible !== "all") {
    const pay = await paymentOf(normalized(row.payload));
    const [order] = pay ? await db.select({ org: orders.organizationId }).from(orders).where(eq(orders.id, pay.orderId)).limit(1) : [];
    if (!order?.org || !sees(visible, order.org)) throw notFound();
  }
  if (row.processedAt) throw new ValidationError("This event was already processed. Use Check status on the payment instead.");
  await processStripeEvent(eventId);
}

// Only when the plugin config already has a `stripe` object: never create a half-configured one.
const touchLastEventAt = (at: number) =>
  db.run(sql`UPDATE app SET integrations_config = json_set(integrations_config, '$.stripe.lastEventAt', ${at}) WHERE json_type(integrations_config, '$.stripe') = 'object'`);

export async function handleStripeWebhook(rawBody: string, signature: string | null): Promise<{ status: 200 | 400 | 500; body: string }> {
  if (!signature) return { status: 400, body: "missing signature" };
  const rt = await stripeRuntime();
  if (!rt) return { status: 500, body: "stripe not configured" };
  let secret: string;
  try {
    secret = await getWebhookSecret(stripeDeps);
  } catch {
    log.warn({}, "stripe webhook secret unavailable");
    return { status: 500, body: "stripe not configured" };
  }
  let event: Stripe.Event;
  try {
    ({ event } = await parseStripeEvent(rt.stripe, rawBody, signature, secret));
  } catch {
    log.warn({}, "stripe webhook signature rejected");
    return { status: 400, body: "bad signature" };
  }

  await db.insert(stripeEvents)
    .values({ eventId: event.id, type: event.type, payload: event as unknown as Record<string, unknown>, receivedAt: Date.now() } as never)
    .onConflictDoNothing();
  await touchLastEventAt(Date.now()).catch((e) => log.warn({ err: (e as Error).message }, "stripe lastEventAt update failed"));

  try {
    await processStripeEvent(event.id);
    return { status: 200, body: "ok" };
  } catch (e) {
    log.error({ eventId: event.id, type: event.type, err: (e as Error).message }, "stripe webhook processing failed");
    return { status: 500, body: "processing failed" };
  }
}

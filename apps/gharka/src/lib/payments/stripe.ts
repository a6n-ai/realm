import { type ConnectDeps, createAndConfirmIntent, fetchIntentStatus, getStripe, readStripeConfig, type StripeDeps } from "@foundry/payments/stripe";
import type { CrmDb } from "../../db/client";
import type { Env } from "../../env";
import { readSecret } from "../secrets";
import type { CardGateway } from "./card-pay";
import type { CheckoutMaker, StripeRefunder } from "./service";
import { createPaymentService } from "./service";
import { integrationsStore } from "./store";

// Checkout links stay payable for 24 hours, Stripe's maximum.
const LINK_TTL_MS = 24 * 60 * 60 * 1000;

/** Stripe deps for one kitchen. The master key is read once here, since @foundry/payments reads it synchronously. */
export async function stripeDepsFor(env: Env, db: CrmDb, org: string): Promise<ConnectDeps> {
  const key = await readSecret(env.INTEGRATIONS_ENCRYPTION_KEY);
  return {
    store: integrationsStore(db, org),
    masterKey: () => key,
    hasOpenPayments: () => createPaymentService(db, org).hasOpenStripe(),
  };
}

/** The app-host URL Stripe posts this kitchen's events to. */
export const webhookUrl = (env: Env, org: string) => `${env.BETTER_AUTH_URL.replace(/\/$/, "")}/api/stripe/${org}`;

export async function stripeStatus(deps: StripeDeps) {
  const cfg = await readStripeConfig(deps);
  return {
    connected: cfg.installed && !!cfg.accountId,
    livemode: cfg.livemode ?? false,
    accountId: cfg.accountId ?? null,
    keyHint: cfg.secretKeyHint ?? null,
    connectedAt: cfg.connectedAt ?? null,
    lastEventAt: cfg.lastEventAt ?? null,
    encryptionReady: !!deps.masterKey(),
  };
}

/** The key the browser needs for the card popup; null while this kitchen's Stripe cannot take a card. */
export async function cardKey(deps: StripeDeps): Promise<string | null> {
  const cfg = await readStripeConfig(deps);
  return cfg.installed && cfg.accountId && deps.masterKey() ? (cfg.publishableKey ?? null) : null;
}

export async function cardGateway(deps: StripeDeps, returnUrl: string): Promise<CardGateway> {
  const { stripe } = await getStripe(deps);
  return {
    // No Stripe customer: the card is charged once and not kept.
    charge: (p) => createAndConfirmIntent(stripe, { amountCents: p.amount, currency: "aed", paymentRef: p.paymentId, description: p.description, confirmationTokenId: p.tokenId, returnUrl }),
    status: (id) => fetchIntentStatus(stripe, id),
    cancelIntent: async (id) => void (await stripe.paymentIntents.cancel(id)),
    async closeLink(id) {
      const s = await stripe.checkout.sessions.retrieve(id);
      if (s.status === "open") await stripe.checkout.sessions.expire(id);
      return s.status === "complete";
    },
  };
}

export function checkoutMaker(deps: StripeDeps, successUrl: string, cancelUrl?: string): CheckoutMaker {
  return async ({ paymentId, amount, description, email }) => {
    const { stripe } = await getStripe(deps);
    const expiresAt = Date.now() + LINK_TTL_MS - 60_000;
    const s = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "aed", unit_amount: amount, product_data: { name: description } } }],
        // paymentRef on the PaymentIntent is what payment_intent.succeeded carries back (normalizeEvent).
        payment_intent_data: { metadata: { paymentRef: paymentId } },
        metadata: { paymentRef: paymentId },
        ...(email ? { customer_email: email } : {}),
        success_url: successUrl,
        ...(cancelUrl ? { cancel_url: cancelUrl } : {}),
        expires_at: Math.floor(expiresAt / 1000),
      },
      { idempotencyKey: `checkout:${paymentId}` },
    );
    if (!s.url) throw new Error("Stripe returned no checkout URL");
    return { sessionId: s.id, url: s.url, expiresAt };
  };
}

export const sessionExpirer = (deps: StripeDeps) => async (sessionId: string) => {
  const { stripe } = await getStripe(deps);
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  if (s.status === "open") await stripe.checkout.sessions.expire(sessionId);
};

/** A link's payment as the webhook would have reported it, or null while it is not paid. For a webhook that never came. */
export const paidSession = async (deps: StripeDeps, sessionId: string, paymentId: string) => {
  const { stripe } = await getStripe(deps);
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  if (s.payment_status !== "paid" || !s.payment_intent) return null;
  const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent.id;
  return { kind: "paid" as const, eventId: `check:${s.id}`, piId, paymentRef: paymentId, amountCents: s.amount_total ?? 0, currency: s.currency ?? "aed" };
};

export const refunder =(deps: StripeDeps): StripeRefunder => async (intentId, amount, key) => {
  const { stripe } = await getStripe(deps);
  // Not refundIntent: it returns only the refund id, and the charge's running total is needed.
  const { charge } = await stripe.refunds.create({ payment_intent: intentId, amount, expand: ["charge"] }, { idempotencyKey: key });
  return typeof charge === "object" ? charge?.amount_refunded : undefined;
};

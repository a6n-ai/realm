import "server-only";
import { createLogger } from "@foundry/commons/logger";
import { findMethod } from "@foundry/payments";
import {
  getStripe,
  StripeNotConfiguredError,
  type ConnectDeps,
  type StripeCustomerStore,
  type StripePluginConfig,
} from "@foundry/payments/stripe";
import { and, eq, isNotNull } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getIntegrationsConfig, getIntegrationsConfigFresh, setIntegrationsConfig } from "@/lib/payments/integrations-config.d1";
import { getPaymentConfig } from "@/lib/payments/payment-config.d1";
import { UNPAID } from "@/lib/payments/status";
import { paymentStatusIn } from "@/lib/payments/status-sql.d1";
import { appOrigin, integrationsMasterKey } from "@/lib/runtime/env";

const log = createLogger("payments.stripe");

/** The Stripe wiring on D1: the same shape as lib/payments/stripe.ts, over the D1 handle. */
export const stripeDeps: ConnectDeps = {
  store: { get: () => getIntegrationsConfigFresh(db), set: (cfg) => setIntegrationsConfig(db, cfg) },
  masterKey: integrationsMasterKey,
  hasOpenPayments: async () => {
    const [row] = await db
      .select({ id: s.payments.id })
      .from(s.payments)
      .where(and(eq(s.payments.method, "stripe"), paymentStatusIn(UNPAID), isNotNull(s.payments.providerRef)))
      .limit(1);
    return !!row;
  },
};

export const customerStore: StripeCustomerStore = {
  async get(userRef) {
    const [u] = await db.select({ id: s.users.stripeCustomerId }).from(s.users).where(eq(s.users.id, userRef)).limit(1);
    return u?.id ?? null;
  },
  async set(userRef, customerId) {
    await db.update(s.users).set({ stripeCustomerId: customerId }).where(eq(s.users.id, userRef));
  },
};

export async function clearStripeCustomer(userRef: string): Promise<void> {
  await db.update(s.users).set({ stripeCustomerId: null }).where(eq(s.users.id, userRef));
}

// cus_ ids belong to one Stripe account and mode; after a switch every stored id is dead.
export async function clearStripeCustomers(): Promise<void> {
  await db.update(s.users).set({ stripeCustomerId: null }).where(isNotNull(s.users.stripeCustomerId));
}

// getStripe only reads the config and runs on every checkout, tax and wallet render; D1 has no cache, so both reads are the same.
const runtimeDeps: ConnectDeps = { ...stripeDeps, store: { get: () => getIntegrationsConfig(db), set: (cfg) => setIntegrationsConfig(db, cfg) } };

/** Null when Stripe is not usable right now. Callers hide the card option instead of failing. */
export async function stripeRuntime(): Promise<{ stripe: Stripe; cfg: StripePluginConfig } | null> {
  try {
    return await getStripe(runtimeDeps);
  } catch (e) {
    if (!(e instanceof StripeNotConfiguredError)) log.error({ err: e }, "stripe runtime unavailable");
    return null;
  }
}

export async function stripeRuntimeUp(): Promise<boolean> {
  return (await stripeRuntime()) != null;
}

export async function stripeMethodAvailable(): Promise<boolean> {
  const method = findMethod(await getPaymentConfig(db), "stripe");
  return !!method?.enabled && (await stripeRuntimeUp());
}

export function appBaseUrl(): string {
  return appOrigin();
}

export const payLink = (paymentId: string): string => `${appBaseUrl()}/me/pay/${paymentId}`;

/** The customer pay page for a card payment, null for any other method. */
export async function stripePayLink(paymentId: string): Promise<string | null> {
  const [row] = await db.select({ method: s.payments.method }).from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
  return row?.method === "stripe" ? payLink(paymentId) : null;
}

export async function webhookUrl(): Promise<string> {
  return `${appBaseUrl()}/api/webhooks/stripe`;
}

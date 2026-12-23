import type { SavedCard } from "@foundry/payments/stripe";
import type { BillingAddress } from "@/lib/payments/billing-address";

import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { billingAddress, e164, type AddressInput } from "./billing-address";

import { listSavedCards } from "./payment-stripe.d1";
import { customerStore, stripeRuntime } from "./stripe.d1";

export async function cardCheckoutContext(db: Db, userId: string, province: string | null, address: AddressInput | null = null): Promise<CardCheckoutContext> {
  const [rt, savedCards, [u], { defaultCountry }] = await Promise.all([
    stripeRuntime(),
    listSavedCards(userId),
    db.select({ name: s.users.name, email: s.users.email, phone: s.users.phone }).from(s.users).where(eq(s.users.id, userId)).limit(1),
    getAppSettingsD1(db),
  ]);
  const sc = rt?.cfg.surcharge;
  // Unknown province: surchargeCents charges 0, so no note either.
  const fee = sc?.enabled && sc.ratePct > 0 && !!province && !sc.excludeProvinces.includes(province.toUpperCase());
  return {
    publishableKey: rt?.cfg.publishableKey ?? null,
    methodLabel: rt?.cfg.methodLabel ?? "Pay with Stripe",
    savedCards,
    prefill: {
      email: u?.email ?? "",
      name: u?.name ?? "",
      phone: e164(u?.phone, defaultCountry),
      address: billingAddress(address, defaultCountry),
    },
    feeNote: fee ? `+${sc.ratePct}% fee on credit cards` : null,
  };
}

/** A fresh saved-cards session (about 30 min) for the card form: minted when it opens, never at page render. Null for a customer Stripe does not know yet. */
export async function customerSessionSecret(userId: string): Promise<string | null> {
  const [rt, customer] = await Promise.all([stripeRuntime(), customerStore.get(userId)]);
  if (!rt || !customer) return null;
  try {
    const session = await rt.stripe.customerSessions.create({
      customer,
      components: {
        payment_element: {
          enabled: true,
          features: { payment_method_redisplay: "enabled", payment_method_save: "enabled", payment_method_save_usage: "off_session", payment_method_remove: "enabled" },
        },
      },
    });
    return session.client_secret;
  } catch {
    // The saved-card list is a convenience; a stale customer id or Stripe hiccup must not block paying with a new card.
    return null;
  }
}

export type CardCheckoutContext = {
  publishableKey: string | null;
  methodLabel: string;
  savedCards: SavedCard[];
  /** Billing details sent with the card; the card form collects none of them. Phone is E.164. */
  prefill: { email: string; name: string; phone: string | null; address: BillingAddress };
  feeNote: string | null;
};

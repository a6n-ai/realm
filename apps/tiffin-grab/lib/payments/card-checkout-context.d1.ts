import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { billingAddress, e164, type AddressInput } from "./billing-address";
import type { CardCheckoutContext } from "./card-checkout-context";
import { listSavedCards } from "./payment-stripe.d1";
import { stripeRuntime } from "./stripe.d1";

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

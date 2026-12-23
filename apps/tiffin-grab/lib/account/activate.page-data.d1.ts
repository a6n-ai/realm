import type { Db } from "@/db/d1/client";
import { getClaimPaymentContext } from "@/lib/payments/claim.d1";
import { stripeMethodAvailable } from "@/lib/payments/stripe.d1";
import { getAppSettingsD1, getPaymentConfigD1 } from "@/lib/settings/settings.d1";
import { activationLocation, activationState, ownedPaymentId } from "./activate.shape";
import { loadActivationD1 } from "./order-access.d1";

/** The activation page of one order; null when it is missing or not the viewer's to see, so ids cannot be probed. */
export async function activatePageDataD1(db: Db, deploymentId: string, session: Parameters<typeof loadActivationD1>[2]) {
  const found = await loadActivationD1(db, deploymentId, session);
  if (!found) return null;
  const state = activationState(found);
  return {
    deploymentId: found.order.deploymentId,
    state,
    payment: state === "review" || state === "pay" ? await paymentStep(db, session.user.id, ownedPaymentId(found)) : null,
    location: activationLocation(found),
  };
}

async function paymentStep(db: Db, userId: string, paymentPublicId: string | null) {
  const ctx = paymentPublicId ? await getClaimPaymentContext(db, { kind: "customer", userId }, paymentPublicId, await getPaymentConfigD1(db)) : null;
  if (!ctx) return { kind: "sign-in" as const };
  if (ctx.methodId !== "stripe") return { kind: "claim" as const, ctx, currency: (await getAppSettingsD1(db)).currency };
  return (await stripeMethodAvailable()) ? { kind: "card" as const, paymentPublicId: ctx.paymentPublicId } : { kind: "card-paused" as const };
}

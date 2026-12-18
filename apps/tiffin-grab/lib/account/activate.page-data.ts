import { loadActivation } from "@/lib/account/order-access";
import { activationLocation, activationState, ownedPaymentId } from "./activate.shape";
import { stripeMethodAvailable } from "@/lib/payments/stripe";
import { getClaimPaymentContext } from "@/lib/payments/verification";
import { getAppSettings } from "@/lib/wire/settings.d1";

/** The activation page of one order; null when it is missing or not the viewer's to see, so ids cannot be probed. */
export async function activatePageData(deploymentId: string, session: Parameters<typeof loadActivation>[1]) {
  const found = await loadActivation(deploymentId, session);
  if (!found) return null;
  const state = activationState(found);
  return {
    deploymentId: found.order.deploymentId,
    state,
    payment: state === "review" || state === "pay" ? await paymentStep(ownedPaymentId(found)) : null,
    location: activationLocation(found),
  };
}
async function paymentStep(paymentPublicId: string | null) {
  const ctx = paymentPublicId ? await getClaimPaymentContext(paymentPublicId) : null;
  if (!ctx) return { kind: "sign-in" as const };
  if (ctx.methodId !== "stripe") return { kind: "claim" as const, ctx, currency: (await getAppSettings()).currency };
  return (await stripeMethodAvailable()) ? { kind: "card" as const, paymentPublicId: ctx.paymentPublicId } : { kind: "card-paused" as const };
}

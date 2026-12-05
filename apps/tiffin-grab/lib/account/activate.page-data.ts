import { loadActivation } from "@/lib/account/order-access";
import { inStatuses, UNPAID } from "@/lib/payments/status";
import { stripeMethodAvailable } from "@/lib/payments/stripe";
import { getClaimPaymentContext } from "@/lib/payments/verification";
import { getAppSettings } from "@/lib/settings";

/** The activation page of one order; null when it is missing or not the viewer's to see, so ids cannot be probed. */
export async function activatePageData(deploymentId: string, session: Parameters<typeof loadActivation>[1]) {
  const found = await loadActivation(deploymentId, session);
  if (!found) return null;
  const { order, payment, owns } = found;
  const state =
    order.status === "waitlisted" ? ("waitlisted" as const)
    : payment?.status === "pending_verification" ? ("review" as const)
    : payment && inStatuses(UNPAID, payment.status) ? ("pay" as const)
    : ("active" as const);
  return {
    deploymentId: order.deploymentId,
    state,
    // Payment details are the owner's alone: staff get the "sign in" line.
    payment: state === "review" || state === "pay" ? await paymentStep(owns && payment ? payment.publicId : null) : null,
    location: order.latitude != null && order.longitude != null ? { lat: order.latitude, lng: order.longitude } : null,
  };
}

async function paymentStep(paymentPublicId: string | null) {
  const ctx = paymentPublicId ? await getClaimPaymentContext(paymentPublicId) : null;
  if (!ctx) return { kind: "sign-in" as const };
  if (ctx.methodId !== "stripe") return { kind: "claim" as const, ctx, currency: (await getAppSettings()).currency };
  return (await stripeMethodAvailable()) ? { kind: "card" as const, paymentPublicId: ctx.paymentPublicId } : { kind: "card-paused" as const };
}

// The payments API as the app calls it. Registers the settle and refund seams the Stripe-side D1 code reads (d1-seams), and binds the global
// db, the signed-in payer or staff member and the payment config for the verification and claim flows.
import { AuthError, NotFoundError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { sees } from "@/lib/tenant/org-scope";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import * as claims from "@/lib/payments/claim.d1";
import { provideSettleDeps, provideSideEffects } from "@/lib/payments/d1-seams";
import { getAppSettingsD1, getPaymentConfigD1 } from "@/lib/settings/settings.d1";
import type { SendMetaEventArgs } from "@foundry/meta-pixel";
import { sendMetaEventAwaitD1 } from "@/lib/meta/capi.d1";
import { sendMetaOrderSubmittedD1 } from "@/lib/meta/order-submitted.d1";
import { stripePayLink } from "@/lib/payments/stripe.d1";
import { uploadPaymentProofD1 } from "@/lib/payments/payment-proof.d1";
import { findUnpaidPayment, settleWithStaffProof } from "@/lib/payments/payment-settle.d1";
import { refundOrder as refundOrderD1 } from "@/lib/payments/reward-reversal.d1";
import { addonDepsD1, refundEffectsD1, verifyDepsD1 } from "@/lib/payments/verify-deps.d1";
import { verifyPayment as verifyPaymentD1 } from "@/lib/payments/verify.d1";
import { isCustomerRole } from "@/lib/roles";

// The builders read nothing at load: every closure takes the Db it is handed.
const verifyDeps = () => verifyDepsD1(d1CalendarDeps(db));

// Registered as factories: they are built when a payment settles, never at load.
provideSideEffects(refundEffectsD1);
provideSettleDeps(() => ({ verify: verifyDeps(), addon: addonDepsD1() }));

async function session() {
  const ses = await getSession();
  if (!ses?.user) throw new AuthError("Sign in to continue");
  return ses;
}

/** A customer pays for their own orders; staff act inside the clients they can see. */
async function payer(): Promise<claims.PayActor> {
  const ses = await session();
  return isCustomerRole(ses.user.role) ? { kind: "customer", userId: ses.user.id } : { kind: "staff", userId: ses.user.id, visible: await resolveSessionVisibleOrgIds(ses) };
}

async function staffPayer(): Promise<Extract<claims.PayActor, { kind: "staff" }>> {
  const ses = await session();
  if (isCustomerRole(ses.user.role)) throw new AuthError("Staff only");
  return { kind: "staff", userId: ses.user.id, visible: await resolveSessionVisibleOrgIds(ses) };
}

/** Staff confirm a payment inside their own clients. The actor is the session; the provider path (webhook) goes through settleStripePayment, never here. */
export async function verifyPayment(paymentId: string): Promise<{ captured: boolean; complete: boolean }> {
  const who = await staffPayer();
  const [p] = await db.select({ organizationId: s.payments.organizationId }).from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
  if (!p || !p.organizationId || !sees(who.visible, p.organizationId)) throw new NotFoundError("Payment not found");
  return verifyPaymentD1(db, paymentId, verifyDeps(), { actorId: who.userId, fromProvider: false });
}

export async function refundOrder(orderId: string, opts: { actorId?: string | null } = {}): Promise<void> {
  const who = await staffPayer();
  await refundOrderD1(db, orderId, who.visible, refundEffectsD1(), { actorId: who.userId, ...opts });
}

export const getClaimPaymentContext = async (paymentId: string) => claims.getClaimPaymentContext(db, await payer(), paymentId, await getPaymentConfigD1(db));
export const getClaimPaymentContextForOrder = async (orderId: string) => claims.getClaimPaymentContextForOrder(db, await payer(), orderId, await getPaymentConfigD1(db));

// The PG versions took an actor id as a last argument; here the actor is the session.
export const claimPayment = async (paymentId: string, input: Parameters<typeof claims.claimPayment>[3], _actorId?: unknown) => {
  await claims.claimPayment(db, await payer(), paymentId, input, await getPaymentConfigD1(db));
  // Funnel only: an offline claim is not a Purchase. Awaited so the isolate cannot end before Meta has the event.
  await sendMetaOrderSubmittedD1(db, paymentId, { send: (args, site) => sendMetaEventAwaitD1(args as SendMetaEventArgs, site), currency: async () => (await getAppSettingsD1(db)).currency });
};
export const rejectPayment = async (paymentId: string, note: string, _actorId?: unknown) => claims.rejectPayment(db, await staffPayer(), paymentId, note);
export async function updatePaymentReference(orderId: string, paymentId: string, reference: string, _actorId?: unknown): Promise<void> {
  const who = await staffPayer();
  const [p] = await db.select({ orderId: s.payments.orderId }).from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
  if (!p || p.orderId !== orderId) throw new NotFoundError("Payment not found");
  await claims.updatePaymentReference(db, who, paymentId, reference);
}

export const findUnpaid = async (orderId: string) => findUnpaidPayment(db, (await staffPayer()).visible, orderId);
export const settleWithProof = async (paymentId: string, input: Parameters<typeof settleWithStaffProof>[3]) =>
  settleWithStaffProof(db, await staffPayer(), paymentId, input, await getPaymentConfigD1(db), verifyDeps());

/** Stores a proof screenshot for a payment the caller may claim: its customer, or staff of its client. */
export async function uploadPaymentProof(paymentId: string, orig: FormDataEntryValue | null, thumb: FormDataEntryValue | null) {
  const ctx = await getClaimPaymentContext(paymentId);
  if (!ctx) throw new NotFoundError("Payment not found");
  return uploadPaymentProofD1(db, paymentId, orig, thumb);
}

/** Staff store the proof of an add-on top-up before its payment row exists: the folder is the order's, and the order must be one they see. */
export async function uploadOrderProof(orderId: string, orig: FormDataEntryValue | null, thumb: FormDataEntryValue | null) {
  const who = await staffPayer();
  const [o] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (!o || !o.organizationId || !sees(who.visible, o.organizationId)) throw new NotFoundError("Order not found");
  return uploadPaymentProofD1(db, orderId, orig, thumb);
}

export { stripePayLink };

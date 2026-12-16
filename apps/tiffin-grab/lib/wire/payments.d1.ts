// The payments API as the app calls it. Registers the settle and refund seams the Stripe-side D1 code reads (d1-seams), and binds the global
// db, the signed-in payer or staff member and the payment config for the verification and claim flows.
import { AuthError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import * as claims from "@/lib/payments/claim.d1";
import { provideSettleDeps, provideSideEffects } from "@/lib/payments/d1-seams";
import { getPaymentConfigD1 } from "@/lib/settings/settings.d1";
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
  const s = await getSession();
  if (!s?.user) throw new AuthError("Sign in to continue");
  return s;
}

/** A customer pays for their own orders; staff act inside the clients they can see. */
async function payer(): Promise<claims.PayActor> {
  const s = await session();
  return isCustomerRole(s.user.role) ? { kind: "customer", userId: s.user.id } : { kind: "staff", userId: s.user.id, visible: await resolveSessionVisibleOrgIds(s) };
}

async function staffPayer(): Promise<Extract<claims.PayActor, { kind: "staff" }>> {
  const s = await session();
  if (isCustomerRole(s.user.role)) throw new AuthError("Staff only");
  return { kind: "staff", userId: s.user.id, visible: await resolveSessionVisibleOrgIds(s) };
}

export const verifyPayment = (paymentId: string, opts: { actorId?: string | null; providerEventId?: string | null; fromProvider?: boolean } = {}) =>
  verifyPaymentD1(db, paymentId, verifyDeps(), opts);

export async function refundOrder(orderId: string, opts: { actorId?: string | null } = {}): Promise<void> {
  const who = await staffPayer();
  await refundOrderD1(db, orderId, who.visible, refundEffectsD1(), { actorId: who.userId, ...opts });
}

export const getClaimPaymentContext = async (paymentId: string) => claims.getClaimPaymentContext(db, await payer(), paymentId, await getPaymentConfigD1(db));
export const getClaimPaymentContextForOrder = async (orderId: string) => claims.getClaimPaymentContextForOrder(db, await payer(), orderId, await getPaymentConfigD1(db));

// The PG versions took an actor id as a last argument; here the actor is the session.
export const claimPayment = async (paymentId: string, input: Parameters<typeof claims.claimPayment>[3], _actorId?: unknown) =>
  claims.claimPayment(db, await payer(), paymentId, input, await getPaymentConfigD1(db));
export const rejectPayment = async (paymentId: string, note: string, _actorId?: unknown) => claims.rejectPayment(db, await staffPayer(), paymentId, note);
export const updatePaymentReference = async (_orderId: string, paymentId: string, reference: string, _actorId?: unknown) =>
  claims.updatePaymentReference(db, await staffPayer(), paymentId, reference);

export const findUnpaid = async (orderId: string) => findUnpaidPayment(db, (await staffPayer()).visible, orderId);
export const settleWithProof = async (paymentId: string, input: Parameters<typeof settleWithStaffProof>[3]) =>
  settleWithStaffProof(db, await staffPayer(), paymentId, input, await getPaymentConfigD1(db), verifyDeps());

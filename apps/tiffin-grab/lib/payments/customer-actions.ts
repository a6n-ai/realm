"use server";

import { revalidateOrder } from "@/lib/revalidate";
import { revalidatePath } from "@/lib/web/cache";
import { NotFoundError } from "@foundry/commons";
import { claimPayment, getClaimPaymentContext, uploadPaymentProof } from "@/lib/wire/payments.d1";
import type { ClaimPaymentContext } from "@/lib/payments/verification.d1";
import { assertCanManageOrder, assertOwnsOrder } from "@/lib/wire/order-access.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { requireCustomerId } from "@/lib/account/customer.d1";
import { runAction, type ActionResult } from "@/lib/actions/action-result";
import { emailOrderReceipt } from "@/lib/wire/customer-actions.d1";

export async function loadClaimPaymentContext(paymentPublicId: string): Promise<ClaimPaymentContext> {
  const ctx = await getClaimPaymentContext(paymentPublicId);
  if (!ctx) throw new NotFoundError("Payment not found");
  await assertCanManageOrder(ctx.orderPublicId);
  return ctx;
}

export async function claimPaymentAction(paymentPublicId: string, form: FormData): Promise<ActionResult> {
  return runAction(() => claimPaymentUnsafe(paymentPublicId, form));
}

async function claimPaymentUnsafe(paymentPublicId: string, form: FormData) {
  const ctx = await loadClaimPaymentContext(paymentPublicId);
  const reference = String(form.get("reference") ?? "").trim() || null;
  const proof = await uploadPaymentProof(
    paymentPublicId,
    form.get("proof"),
    form.get("proof_thumb"),
  );
  await claimPayment(paymentPublicId, { reference, proof }, await currentUserId());
  revalidatePath("/me");
  revalidatePath("/me/wallet");
  revalidateOrder(ctx.orderPublicId, { orderList: true });
  revalidatePath("/dashboard/payments/requests");
}

export async function emailReceiptAction(orderPublicId: string): Promise<ActionResult> {
  return runAction(async () => {
    const userId = await requireCustomerId(new NotFoundError("Order not found"));
    await assertOwnsOrder(orderPublicId);
    await emailOrderReceipt(orderPublicId);
  });
}

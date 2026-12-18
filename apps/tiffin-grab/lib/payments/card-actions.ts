"use server";

import { revalidatePath } from "@/lib/web/cache";
import { AuthError } from "@foundry/commons";
import { getSession } from "@/lib/auth/session.d1";
import { removeSavedCard as removeCard } from "@/lib/payments/payment-stripe.d1";
import { runAction, type ActionResult } from "@/lib/actions/action-result";

export async function removeSavedCard(paymentMethodId: string): Promise<ActionResult> {
  return runAction(async () => {
    const session = await getSession();
    if (!session?.user?.id) throw new AuthError();
    await removeCard(session.user.id, paymentMethodId);
    revalidatePath("/me/account");
  });
}

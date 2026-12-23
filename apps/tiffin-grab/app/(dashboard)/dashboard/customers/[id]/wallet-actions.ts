"use server";

import { ValidationError } from "@foundry/commons";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { staffAttachReferral } from "@/lib/wire/groups-wallet.d1";
import { walletService } from "@/lib/wire/wallet.d1";

export async function adjustCustomerCoinsAction(
  customerPublicId: string,
  input: { coins: number; memo: string },
): Promise<ActionResult> {
  return staffAction({ guard: { wallet: ["give"] }, revalidate: [[`/dashboard/customers/${customerPublicId}`, "layout"]] }, async () => {
    const userId = customerPublicId;
    await walletService.adjust({ userId, coins: input.coins, memo: input.memo, actorId: await currentUserId() });
  });
}

const ATTACH_ERRORS: Record<string, string> = {
  unknown_code: "No active customer has that code.",
  self: "That is this customer's own code.",
  already: "This customer already has a referrer.",
  not_eligible: "This customer can't be referred (staff account, or they referred that person).",
  repeat_customer: "Only a customer on their first paid order can be referred.",
};

/** Adds the referral code a customer forgot at checkout; pays both sides now if their first order is paid. */
export async function attachReferralCodeAction(
  customerPublicId: string,
  code: string,
): Promise<ActionResult<{ friend?: number; referrer?: number; skipped?: string }>> {
  return staffAction({ guard: { wallet: ["give"] }, revalidate: [[`/dashboard/customers/${customerPublicId}`, "layout"]] }, async () => {
    const res = await staffAttachReferral(customerPublicId, code, await currentUserId());
    if (res.result !== "attached") throw new ValidationError(ATTACH_ERRORS[res.result]);
    return { friend: res.friend, referrer: res.referrer, skipped: res.skipped };
  });
}

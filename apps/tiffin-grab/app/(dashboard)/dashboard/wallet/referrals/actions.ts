"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { setReferralSettings } from "@/lib/referrals/referral-settings";

// Validated again in the service; this is the admin gate.
export async function setReferralSettingsAction(input: unknown): Promise<ActionResult> {
  return staffAction({ guard: { wallet: ["manage"] }, revalidate: ["/dashboard/wallet/referrals"] }, async () => {
    await setReferralSettings(input);
  });
}

"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { db } from "@/db/d1/client";
import { currentUserId } from "@/lib/services/session-user.d1";
import { setReferralSettingsD1 } from "@/lib/settings/config.d1";

// Validated again in the service; this is the admin gate.
export async function setReferralSettingsAction(input: unknown): Promise<ActionResult> {
  return staffAction({ guard: { wallet: ["manage"] }, revalidate: ["/dashboard/wallet/referrals"] }, async () => {
    await setReferralSettingsD1(db, input, await currentUserId());
  });
}

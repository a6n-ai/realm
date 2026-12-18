"use server";

import { appTodayIso } from "@/lib/dates/today";
import { ValidationError } from "@foundry/commons";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { getDiscountPolicy } from "@/lib/wire/dashboard-context.d1";
import { couponsService } from "@/lib/coupons/coupons.service";
import { userIdByPublicId } from "@/lib/identity/user-ids";
import { repAllowanceFor, repAllowanceZone } from "@/lib/coupons/rep-allowance";

export type RepCodeAllowance = { capAmount: number; capPct: number; left: number; total: number; validityHours: number };

// The signed-in staff member's own allowance and today's count. Always the session's
// account: a code is issued on the account of whoever is signed in, never a client-sent id.
async function ownAllowance() {
  const publicId = (await getSession())?.user?.id;
  const staffId = publicId ? await userIdByPublicId(publicId) : null;
  const allowance = publicId ? repAllowanceFor(await getDiscountPolicy(), publicId) : null;
  if (!staffId || !allowance) throw new ValidationError("Staff discounts are not enabled for your account");
  const istDate = appTodayIso(await repAllowanceZone());
  return { staffId, allowance, istDate };
}

const view = (a: { capAmount: number; capPct: number; dailyUses: number; codeValidityHours: number }, used: number): RepCodeAllowance => ({
  capAmount: a.capAmount,
  capPct: a.capPct,
  left: Math.max(0, a.dailyUses - used),
  total: a.dailyUses,
  validityHours: a.codeValidityHours,
});

export async function repCodeAllowance(): Promise<ActionResult<{ allowance: RepCodeAllowance }>> {
  return staffAction({ guard: { order: ["write"] } }, async () => {
    const { staffId, allowance, istDate } = await ownAllowance();
    return { allowance: view(allowance, await couponsService.repUsesToday(db, staffId, istDate)) };
  });
}

export async function issueRepCode(
  amount: number,
  note?: string,
): Promise<ActionResult<{ code: string; expiresAt: number; allowance: RepCodeAllowance }>> {
  return staffAction({ guard: { order: ["write"] }, revalidate: [["/dashboard/discounts", "layout"]] }, async () => {
    const { staffId, allowance, istDate } = await ownAllowance();
    if (!Number.isFinite(amount)) throw new ValidationError("Enter a discount amount");
    const expiresAt = Date.now() + allowance.codeValidityHours * 3_600_000;
    const { code, usedToday } = await couponsService.issueRepCode({
      ownerUserId: staffId,
      istDate,
      amount,
      capPct: allowance.capPct,
      capAmount: allowance.capAmount,
      dailyUses: allowance.dailyUses,
      expiresAt,
      note: note?.slice(0, 200),
    });
    return { code, expiresAt, allowance: view(allowance, usedToday) };
  });
}

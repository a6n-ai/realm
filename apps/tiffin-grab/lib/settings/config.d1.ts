import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DiscountPolicy } from "@/db/schema/types";
import { REFERRAL_OFF, referralColumns, type ReferralSettings } from "@/lib/referrals/referral-settings.pure";
import { SUPPORT_HOURS_DEFAULT, parseSupportHours, type SupportHours } from "@/lib/support/support-hours";
import type { LeadAssignmentConfig } from "@/lib/staff/assignment";
import { readAssignment } from "@/lib/staff/lead-assignment.pure";
import { assertProvinceTaxes, type ProvinceTaxes } from "@/lib/tax/province-taxes.pure";
import { saveSettingD1 } from "./settings.d1";

/** D1 twins of the small one-key settings modules. Reads are fresh; every write goes through saveSettingD1, which evicts the cache. Callers check the permission. */

export async function getProvinceTaxesD1(db: Db): Promise<ProvinceTaxes> {
  const [row] = await db.select({ v: s.app.provinceTaxes }).from(s.app).limit(1);
  return row?.v ?? {};
}
export async function setProvinceTaxesD1(db: Db, taxes: ProvinceTaxes, actorId: string | null = null): Promise<void> {
  assertProvinceTaxes(taxes);
  await saveSettingD1(db, { provinceTaxes: taxes }, actorId);
}

export async function getSupportHoursD1(db: Db): Promise<SupportHours> {
  const [row] = await db.select({ sh: s.app.supportHours }).from(s.app).limit(1);
  try {
    return parseSupportHours(row?.sh);
  } catch {
    return SUPPORT_HOURS_DEFAULT;
  }
}
export async function setSupportHoursD1(db: Db, input: unknown, actorId: string | null = null): Promise<void> {
  let cfg: SupportHours;
  try {
    cfg = parseSupportHours(input);
  } catch (e) {
    throw new ValidationError(e instanceof Error ? e.message : "Invalid support hours");
  }
  await saveSettingD1(db, { supportHours: cfg }, actorId);
}

export async function getLeadAssignmentD1(db: Db): Promise<LeadAssignmentConfig> {
  const [row] = await db.select({ la: s.app.leadAssignment }).from(s.app).limit(1);
  return readAssignment(row?.la);
}
export async function setLeadAssignmentD1(db: Db, cfg: LeadAssignmentConfig, actorId: string | null = null): Promise<void> {
  await saveSettingD1(db, { leadAssignment: cfg }, actorId);
}

export async function getReferralSettingsD1(db: Db): Promise<ReferralSettings> {
  const [row] = await db.select({
    mode: s.app.referralMode,
    referrerValue: s.app.referralReferrerValue,
    friendValue: s.app.referralFriendValue,
    maxPerReferrer: s.app.referralMaxPerReferrer,
  }).from(s.app).limit(1);
  return row ?? REFERRAL_OFF;
}
export async function setReferralSettingsD1(db: Db, input: unknown, actorId: string | null = null): Promise<void> {
  await saveSettingD1(db, referralColumns(input), actorId);
}

export async function setDiscountPolicyD1(db: Db, policy: DiscountPolicy, actorId: string | null = null): Promise<void> {
  await saveSettingD1(db, { discountPolicy: policy }, actorId);
}

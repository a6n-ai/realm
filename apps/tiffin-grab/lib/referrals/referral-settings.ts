import { settingsCache, saveSetting } from "@/lib/settings";
import { db } from "@/db/client";
import { app } from "@/db/schema";
import { REFERRAL_OFF, referralColumns, type ReferralSettings } from "./referral-settings.pure";

export type { ReferralSettings };

/** Referral rewards. Both values 0 = referrals off. Read on every paid order. */
export async function getReferralSettings(): Promise<ReferralSettings> {
  return settingsCache.getOrSet("referral", async () => {
    const [row] = await db.select({
      mode: app.referralMode,
      referrerValue: app.referralReferrerValue,
      friendValue: app.referralFriendValue,
      maxPerReferrer: app.referralMaxPerReferrer,
    }).from(app).limit(1);
    return row ?? REFERRAL_OFF;
  });
}

export async function setReferralSettings(input: unknown): Promise<void> {
  await saveSetting(referralColumns(input));
}

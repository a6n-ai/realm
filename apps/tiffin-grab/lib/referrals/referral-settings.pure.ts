import { z } from "zod";
import { ValidationError } from "@foundry/commons";

export type ReferralSettings = { mode: "flat" | "pct"; referrerValue: number; friendValue: number; maxPerReferrer: number | null };

export const REFERRAL_OFF: ReferralSettings = { mode: "flat", referrerValue: 0, friendValue: 0, maxPerReferrer: null };

const referralSettingsSchema = z.object({
  mode: z.enum(["flat", "pct"]),
  referrerValue: z.number().int().min(0),
  friendValue: z.number().int().min(0),
  maxPerReferrer: z.number().int().min(1).nullable(),
}).refine((s) => s.mode === "flat" || (s.referrerValue <= 100 && s.friendValue <= 100), {
  message: "A percent reward must be between 0 and 100",
});

/** The app columns a valid input writes. */
export function referralColumns(input: unknown) {
  const parsed = referralSettingsSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid referral settings");
  const s = parsed.data;
  return {
    referralMode: s.mode,
    referralReferrerValue: s.referrerValue,
    referralFriendValue: s.friendValue,
    referralMaxPerReferrer: s.maxPerReferrer,
  };
}

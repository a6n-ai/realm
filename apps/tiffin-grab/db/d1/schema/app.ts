import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import type { IntegrationsConfig } from "@foundry/clover";
import type { PaymentConfig } from "@foundry/payments";
import type { DiscountPolicy } from "../../schema/types";
import { APP_DEFAULTS } from "../../schema/app-defaults";


export type SupportHours = {
  /** Index 0 = Sunday (JS `getDay`). null = no support that day. */
  days: (DayHours | null)[];
  /** Usual time to a first reply, in hours. null = not promised. */
  replyWithinHours: number | null;
};
export type DayHours = { open: string; close: string };

export const appDef = defineTable(
  "app",
  {
    ...c.updatable("aps"),
    publicId: c.alias("public_id", "id"),
    timezone: c.text("timezone").notNull().default(APP_DEFAULTS.timezone),
    cutoffHour: c.int("cutoff_hour").notNull().default(APP_DEFAULTS.cutoffHour),
    defaultMaxPauses: c.int("default_max_pauses"),
    defaultMaxPauseDaysTotal: c.int("default_max_pause_days_total"),
    defaultMaxPauseStretchDays: c.int("default_max_pause_stretch_days"),
    minTiffinsPerWeek: c.int("min_tiffins_per_week").notNull().default(APP_DEFAULTS.minTiffinsPerWeek),
    maxTiffinsPerWeek: c.int("max_tiffins_per_week").notNull().default(APP_DEFAULTS.maxTiffinsPerWeek),
    maxDiscountPct: c.int("max_discount_pct").notNull().default(APP_DEFAULTS.maxDiscountPct),
    maxTiffinsPerTrip: c.int("max_tiffins_per_trip").notNull().default(APP_DEFAULTS.maxTiffinsPerTrip),
    moveWindowDays: c.int("move_window_days").notNull().default(APP_DEFAULTS.moveWindowDays),
    currency: c.text("currency").notNull().default(APP_DEFAULTS.currency),
    defaultCountry: c.text("default_country"),
    leadAssignment: c.json("lead_assignment"),
    trackedEmailEvents: c.json<string[]>("tracked_email_events"),
    mealTypes: c.json("meal_types"),
    discountPolicy: c.json<DiscountPolicy>("discount_policy"),
    paymentConfig: c.json<PaymentConfig>("payment_config"),
    integrationsConfig: c.json<IntegrationsConfig>("integrations_config"),
    supportHours: c.json<SupportHours>("support_hours"),
    maxWalletBalance: c.int("max_wallet_balance"),
    maxCoinPctOfSubtotal: c.int("max_coin_pct_of_subtotal"),
    maxCoinRedeemPctOfBalance: c.int("max_coin_redeem_pct_of_balance"),
    coinEarnPct: c.real("coin_earn_pct").notNull().default(0), // a percentage the app reads as a number (Postgres numeric mode "number")
    referralMode: c.text("referral_mode").$type<"flat" | "pct">().notNull().default("flat"),
    referralReferrerValue: c.int("referral_referrer_value").notNull().default(0),
    referralFriendValue: c.int("referral_friend_value").notNull().default(0),
    referralMaxPerReferrer: c.int("referral_max_per_referrer"),
    provinceTaxes: c.json<Record<string, { name: string; ratePct: number }[]>>("province_taxes"),
    profitabilityAssumptions: c.json<{
    kitchenCostPerTiffin: number;
    driverCostPerTiffin: number;
    otherCostPerTiffin: number;
    marketingMonthly: number;
    salaryMonthly: number;
    otherMonthly: number;
  }>("profitability_assumptions"),
  },
);

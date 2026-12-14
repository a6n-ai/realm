import { ValidationError, tzToDefaultCountry, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { parsePaymentConfig, type PaymentConfig } from "@foundry/payments";
import { asc, desc, eq, isNull } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { couponKind } from "@/db/d1/schema/coupons";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { DiscountPolicy } from "@/db/schema/types";
import type { CoinConfig } from "@/lib/orders/coin-quote";
import type { ReferralConfig } from "@/lib/referrals/referrals.d1";
import type { AwardConfig } from "@/lib/wallet/wallet.d1";
import { cutoffHourOn, type CutoffChange, type WeeklyCutoff } from "./cutoff-hour";

// Every kind honored; the rep daily allowance is off until an admin opts in.
const DISCOUNT_POLICY_DEFAULT: DiscountPolicy = {
  enabledKinds: [...couponKind.enumValues],
  repDaily: { enabled: false, defaultCapPct: 0, defaultCapAmount: 0, defaultDailyUses: 1, codeValidityHours: 48, perRep: {} },
};

export type AppSettingsD1 = {
  timezone: string;
  baseCutoffHour: number;
  cutoffChanges: CutoffChange[];
  weeklyCutoffs: Record<string, WeeklyCutoff>;
  /** The hour that applies to tomorrow's delivery. Never write it back: the stored value is baseCutoffHour. */
  cutoffHour: number;
  /** The same without temporary changes: what the website and listings state. */
  standingCutoffHour: number;
  currency: string;
  defaultCountry: CountryCode;
  minTiffinsPerWeek: number;
  maxTiffinsPerWeek: number;
  maxDiscountPct: number;
};

/** The one app row, read fresh (no cache: a handful of tiny reads, and a cache is a wiring decision). */
export async function getAppSettingsD1(db: Db, now = Date.now()): Promise<AppSettingsD1> {
  const [[row], changes, weekly] = await Promise.all([
    db.select({ timezone: s.app.timezone, cutoffHour: s.app.cutoffHour, currency: s.app.currency, minTiffinsPerWeek: s.app.minTiffinsPerWeek, maxTiffinsPerWeek: s.app.maxTiffinsPerWeek, maxDiscountPct: s.app.maxDiscountPct, defaultCountry: s.app.defaultCountry }).from(s.app).limit(1),
    db.select({ fromDate: s.cutoffChanges.fromDate, untilDate: s.cutoffChanges.untilDate, hour: s.cutoffChanges.hour, createdAt: s.cutoffChanges.createdAt })
      .from(s.cutoffChanges).where(isNull(s.cutoffChanges.cancelledAt)).orderBy(asc(s.cutoffChanges.createdAt), asc(s.cutoffChanges.id)),
    db.select({ key: s.foodCategories.key, weekday: s.foodCategories.cutoffWeekday, hour: s.foodCategories.cutoffHour }).from(s.foodCategories),
  ]);
  const timezone = row?.timezone ?? APP_DEFAULTS.timezone;
  const baseCutoffHour = row?.cutoffHour ?? APP_DEFAULTS.cutoffHour;
  const tomorrow = addDaysIso(zonedDateIso(now, timezone), 1);
  return {
    timezone,
    baseCutoffHour,
    cutoffChanges: changes,
    weeklyCutoffs: Object.fromEntries(weekly.flatMap((r) => (r.weekday && r.hour != null ? [[r.key, { weekday: r.weekday, hour: r.hour }]] : []))),
    cutoffHour: cutoffHourOn(tomorrow, baseCutoffHour, changes),
    standingCutoffHour: cutoffHourOn(tomorrow, baseCutoffHour, changes.filter((c) => c.untilDate == null)),
    currency: row?.currency ?? APP_DEFAULTS.currency,
    minTiffinsPerWeek: row?.minTiffinsPerWeek ?? APP_DEFAULTS.minTiffinsPerWeek,
    maxTiffinsPerWeek: row?.maxTiffinsPerWeek ?? APP_DEFAULTS.maxTiffinsPerWeek,
    maxDiscountPct: row?.maxDiscountPct ?? APP_DEFAULTS.maxDiscountPct,
    defaultCountry: (row?.defaultCountry as CountryCode | null) ?? tzToDefaultCountry(timezone),
  };
}

/** No row or garbage means no methods (simulated mode). */
export async function getPaymentConfigD1(db: Db): Promise<PaymentConfig> {
  const [row] = await db.select({ pc: s.app.paymentConfig }).from(s.app).limit(1);
  return parsePaymentConfig(row?.pc ?? undefined);
}

export async function getDiscountPolicyD1(db: Db): Promise<DiscountPolicy> {
  const [row] = await db.select({ dp: s.app.discountPolicy }).from(s.app).limit(1);
  const dp = (row?.dp as Partial<DiscountPolicy> | null) ?? {};
  return { enabledKinds: dp.enabledKinds ?? [...DISCOUNT_POLICY_DEFAULT.enabledKinds], repDaily: { ...DISCOUNT_POLICY_DEFAULT.repDaily, ...(dp.repDaily ?? {}) } };
}

/** The newest coin rate for the currency (rates are append-only) and the two redemption caps. A currency with no rate is refused. */
export async function loadCoinConfigD1(db: Db, currency?: string): Promise<CoinConfig> {
  const cur = currency ?? (await getAppSettingsD1(db)).currency;
  const [[rate], [caps]] = await Promise.all([
    db.select({ v: s.coinRate.valuePerCoin }).from(s.coinRate).where(eq(s.coinRate.currency, cur)).orderBy(desc(s.coinRate.createdAt)).limit(1),
    db.select({ maxPct: s.app.maxCoinPctOfSubtotal, maxRedeemPctOfBalance: s.app.maxCoinRedeemPctOfBalance }).from(s.app).limit(1),
  ]);
  if (!rate) throw new ValidationError(`No coin rate for ${cur}`);
  return { rate: Number(rate.v), maxPct: caps?.maxPct ?? null, maxRedeemPctOfBalance: caps?.maxRedeemPctOfBalance ?? null };
}

/** What a paid order earns: the earn-back coin percent and the referral reward, both with the coin value in force (null when none is set). */
export async function loadAwardConfigsD1(db: Db): Promise<{ coins: AwardConfig; referral: ReferralConfig }> {
  const [{ currency }, [row]] = await Promise.all([
    getAppSettingsD1(db),
    db.select({ pct: s.app.coinEarnPct, cap: s.app.maxWalletBalance, mode: s.app.referralMode, referrerValue: s.app.referralReferrerValue, friendValue: s.app.referralFriendValue, maxPerReferrer: s.app.referralMaxPerReferrer }).from(s.app).limit(1),
  ]);
  const [rateRow] = await db.select({ v: s.coinRate.valuePerCoin }).from(s.coinRate).where(eq(s.coinRate.currency, currency)).orderBy(desc(s.coinRate.createdAt)).limit(1);
  const rate = rateRow ? Number(rateRow.v) : null;
  const cap = row?.cap ?? null;
  return {
    coins: { pct: row?.pct ?? 0, cap, rate, currency },
    referral: { mode: row?.mode ?? "flat", referrerValue: row?.referrerValue ?? 0, friendValue: row?.friendValue ?? 0, maxPerReferrer: row?.maxPerReferrer ?? null, rate, walletCap: cap },
  };
}

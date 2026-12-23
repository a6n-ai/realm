import { ValidationError, tzToDefaultCountry, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { parsePaymentConfig, type PaymentConfig } from "@foundry/payments";
import { asc, desc, eq, isNull } from "drizzle-orm";
import { settingsCache } from "./settings-cache";
import type { Country as CountryCode } from "react-phone-number-input";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { couponKind } from "@/db/d1/schema/coupons";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { DiscountPolicy } from "@/db/schema/types";
import type { CoinConfig } from "@/lib/orders/coin-quote";
import type { ReferralConfig } from "@/lib/referrals/referrals.d1";
import type { AwardConfig } from "@/lib/wallet/wallet.d1";
import { cutoffHourOn, type CutoffChange, type CutoffRules, type WeeklyCutoff } from "./cutoff-hour";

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
  /** Most tiffins one delivery carries per person. */
  maxTiffinsPerTrip: number;
  /** Days past a plan's last delivery a tiffin may be moved to. */
  moveWindowDays: number;
};

/** The one app row, read fresh (no cache: a handful of tiny reads, and a cache is a wiring decision). */
export async function getAppSettingsD1(db: Db, now = Date.now()): Promise<AppSettingsD1> {
  const [[row], changes, weekly] = await Promise.all([
    db.select({ timezone: s.app.timezone, cutoffHour: s.app.cutoffHour, currency: s.app.currency, minTiffinsPerWeek: s.app.minTiffinsPerWeek, maxTiffinsPerWeek: s.app.maxTiffinsPerWeek, maxDiscountPct: s.app.maxDiscountPct, maxTiffinsPerTrip: s.app.maxTiffinsPerTrip, moveWindowDays: s.app.moveWindowDays, defaultCountry: s.app.defaultCountry }).from(s.app).limit(1),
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
    maxTiffinsPerTrip: row?.maxTiffinsPerTrip ?? APP_DEFAULTS.maxTiffinsPerTrip,
    moveWindowDays: row?.moveWindowDays ?? APP_DEFAULTS.moveWindowDays,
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

/** The one place the app row is written or first created; evicts the settings cache so every read sees it. */
export async function saveSettingD1(db: Db, patch: Record<string, unknown>, actorId: string | null = null): Promise<void> {
  const now = Date.now();
  const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
  if (row) await db.update(s.app).set({ ...patch, updatedAt: now, updatedBy: actorId } as never).where(eq(s.app.id, row.id));
  else await db.insert(s.app).values({ ...APP_DEFAULTS, ...patch, createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId } as never);
  await settingsCache.evictAll();
}

export type GeneralSettingsInput = {
  timezone?: string;
  cutoffHour?: number;
  currency?: string;
  defaultCountry?: CountryCode | null;
  defaultMaxPauses?: number | null;
  defaultMaxPauseDaysTotal?: number | null;
  defaultMaxPauseStretchDays?: number | null;
  minTiffinsPerWeek?: number;
  maxTiffinsPerWeek?: number;
  maxDiscountPct?: number;
  maxTiffinsPerTrip?: number;
  moveWindowDays?: number;
};

/** A week is the least that keeps "Move to end of plan" reachable; the ceilings keep the Move picker's day list short. */
export const MOVE_LIMIT_RANGES = { maxTiffinsPerTrip: { min: 1, max: 10 }, moveWindowDays: { min: 7, max: 180 } } as const;

export async function saveGeneralSettingsD1(db: Db, input: GeneralSettingsInput, actorId: string | null = null): Promise<void> {
  const [row] = await db.select({ min: s.app.minTiffinsPerWeek, max: s.app.maxTiffinsPerWeek, currency: s.app.currency }).from(s.app).limit(1);
  const min = input.minTiffinsPerWeek ?? row?.min ?? APP_DEFAULTS.minTiffinsPerWeek;
  const max = input.maxTiffinsPerWeek ?? row?.max ?? APP_DEFAULTS.maxTiffinsPerWeek;
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 7 || min > max) {
    throw new ValidationError("Tiffins per week must be whole numbers with 1 ≤ min ≤ max ≤ 7");
  }
  const maxDiscountPct = input.maxDiscountPct;
  if (maxDiscountPct !== undefined && (!Number.isInteger(maxDiscountPct) || maxDiscountPct < 0 || maxDiscountPct > 100)) {
    throw new ValidationError("Max discount must be a whole percent from 0 to 100");
  }
  for (const [key, label] of [["maxTiffinsPerTrip", "Tiffins per delivery"], ["moveWindowDays", "Move window"]] as const) {
    const v = input[key];
    const { min, max } = MOVE_LIMIT_RANGES[key];
    if (v !== undefined && (!Number.isInteger(v) || v < min || v > max)) throw new ValidationError(`${label} must be a whole number from ${min} to ${max}`);
  }
  // undefined = leave unchanged; null = clear (unlimited / timezone fallback).
  await saveSettingD1(db, {
    currency: input.currency ?? row?.currency ?? APP_DEFAULTS.currency,
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.cutoffHour !== undefined ? { cutoffHour: input.cutoffHour } : {}),
    minTiffinsPerWeek: min,
    maxTiffinsPerWeek: max,
    ...(maxDiscountPct !== undefined ? { maxDiscountPct } : {}),
    ...(input.maxTiffinsPerTrip !== undefined ? { maxTiffinsPerTrip: input.maxTiffinsPerTrip } : {}),
    ...(input.moveWindowDays !== undefined ? { moveWindowDays: input.moveWindowDays } : {}),
    ...(input.defaultCountry !== undefined ? { defaultCountry: input.defaultCountry } : {}),
    ...(input.defaultMaxPauses !== undefined ? { defaultMaxPauses: input.defaultMaxPauses } : {}),
    ...(input.defaultMaxPauseDaysTotal !== undefined ? { defaultMaxPauseDaysTotal: input.defaultMaxPauseDaysTotal } : {}),
    ...(input.defaultMaxPauseStretchDays !== undefined ? { defaultMaxPauseStretchDays: input.defaultMaxPauseStretchDays } : {}),
  }, actorId);
}

/** Raw stored value for the settings editor: NULL means "auto (from timezone)". */
export async function getDefaultCountrySettingD1(db: Db): Promise<CountryCode | null> {
  const [row] = await db.select({ dc: s.app.defaultCountry }).from(s.app).limit(1);
  return (row?.dc as CountryCode | null) ?? null;
}

/** Raw stored pause-limit defaults for the settings editor: NULL means unlimited. */
export async function getPauseDefaultsSettingD1(db: Db) {
  const [row] = await db
    .select({ defaultMaxPauses: s.app.defaultMaxPauses, defaultMaxPauseDaysTotal: s.app.defaultMaxPauseDaysTotal, defaultMaxPauseStretchDays: s.app.defaultMaxPauseStretchDays })
    .from(s.app)
    .limit(1);
  return {
    defaultMaxPauses: row?.defaultMaxPauses ?? null,
    defaultMaxPauseDaysTotal: row?.defaultMaxPauseDaysTotal ?? null,
    defaultMaxPauseStretchDays: row?.defaultMaxPauseStretchDays ?? null,
  };
}

/** Uncached, for writes that re-stamp delivery rows: another isolate's cached copy may be behind. */
export async function readCutoffSettingsD1(db: Db): Promise<CutoffRules> {
  const s0 = await getAppSettingsD1(db);
  return { timezone: s0.timezone, baseCutoffHour: s0.baseCutoffHour, cutoffChanges: s0.cutoffChanges, weeklyCutoffs: s0.weeklyCutoffs };
}

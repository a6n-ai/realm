import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { app, auditLog } = await import("@/db/schema");
const { getAppSettings } = await import("@/lib/settings");
const { setAppSettings } = await import("@/lib/deliveries/set-app-settings");
const { getMealTypes, setMealTypes } = await import("@/lib/menu/meal-types-settings");
const { DEFAULT_MEAL_TYPES } = await import("@/lib/menu/meal-types");

// `app` is the tenant row every app_id FK points at, so deleting it 23503s: bypass FK checks for one transaction (SET
// LOCAL) and restore the row afterwards.
let originalApp: (typeof app.$inferSelect) | undefined;

beforeAll(async () => {
  [originalApp] = await db.select().from(app).limit(1);
});

// Read tests can use an empty table. Setter tests cannot: app_id defaults to current_app_id(), NULL when app is empty
// (23502),
// so they reset the row's columns instead of deleting it.
async function clearAppSingleton() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.delete(auditLog).where(eq(auditLog.entity, "app"));
    await tx.delete(app);
  });
}

async function resetAppToDefaults() {
  // A prior test in this file may have called clearAppSingleton() and left the
  // row absent — restore it (same id, so category_plans/audit_log FKs stay valid)
  // before updating it back to defaults.
  const [row] = await db.select({ id: app.id }).from(app).limit(1);
  if (!row && originalApp) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.insert(app).values(originalApp!);
    });
  }
  await db.update(app).set({
    timezone: "America/Toronto",
    cutoffHour: 18,
    defaultMaxPauses: null,
    defaultMaxPauseDaysTotal: null,
    defaultMaxPauseStretchDays: null,
    currency: "INR",
    defaultCountry: null,
    leadAssignment: null,
    mealTypes: null,
    discountPolicy: null,
    paymentConfig: null,
    integrationsConfig: null,
    maxWalletBalance: null,
  });
  await db.delete(auditLog).where(eq(auditLog.entity, "app"));
}

async function restoreAppSingleton() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.delete(auditLog).where(eq(auditLog.entity, "app"));
    await tx.delete(app);
    if (originalApp) await tx.insert(app).values(originalApp);
  });
}

describe("meal types", () => {
  afterAll(restoreAppSingleton);

  it("returns defaults when unset", async () => {
    await clearAppSingleton();
    expect(await getMealTypes()).toEqual(DEFAULT_MEAL_TYPES);
  });

  it("persists and reads back; rejects invalid", async () => {
    await resetAppToDefaults();
    const cfg = { ...DEFAULT_MEAL_TYPES, tiffin: { ...DEFAULT_MEAL_TYPES.tiffin, titlePrefix: "Tiffin Specials" } };
    await setMealTypes(cfg);
    expect((await getMealTypes()).tiffin.titlePrefix).toBe("Tiffin Specials");
    await expect(setMealTypes({ tiffin: { accent: "nope", titlePrefix: "x" } } as never)).rejects.toThrow();
  });
});

describe("app-settings service (integration)", () => {
  afterAll(restoreAppSingleton);

  it("returns defaults when no row exists", async () => {
    await clearAppSingleton();
    const s = await getAppSettings();
    expect(s).toEqual({ timezone: "America/Toronto", cutoffHour: 18, standingCutoffHour: 18, baseCutoffHour: 18, cutoffChanges: [], currency: "INR", defaultCountry: "CA", minTiffinsPerWeek: 3, maxTiffinsPerWeek: 7, maxDiscountPct: 25, weeklyCutoffs: {} });
  });

  it("resolves defaultCountry: explicit setting wins, else timezone fallback", async () => {
    await resetAppToDefaults();
    // No explicit country + Kolkata timezone → tzToDefaultCountry fallback (IN).
    await setAppSettings({ timezone: "Asia/Kolkata", cutoffHour: 18 });
    expect((await getAppSettings()).defaultCountry).toBe("IN");
    await setAppSettings({ timezone: "Asia/Kolkata", cutoffHour: 18, defaultCountry: "GB" });
    expect((await getAppSettings()).defaultCountry).toBe("GB");
    await setAppSettings({ timezone: "Asia/Kolkata", cutoffHour: 18, defaultCountry: null });
    expect((await getAppSettings()).defaultCountry).toBe("IN");
  });

  it("updates the singleton and audits it", async () => {
    await resetAppToDefaults();
    await setAppSettings({ timezone: "America/Toronto", cutoffHour: 17 });
    let s = await getAppSettings();
    expect(s.cutoffHour).toBe(17);
    await setAppSettings({ timezone: "America/Toronto", cutoffHour: 19 });
    s = await getAppSettings();
    expect(s.cutoffHour).toBe(19);
    const rows = await db.select().from(app);
    expect(rows).toHaveLength(1);
    const audits = await db.select().from(auditLog).where(eq(auditLog.entity, "app"));
    expect(audits.some((r) => r.operation === "update")).toBe(true);
  });
});

describe("coin earn percent", () => {
  afterAll(restoreAppSingleton);

  it("defaults to 0 (earning off) and stores a percent with decimals", async () => {
    const { getCoinEarnPct, setCoinEarnPct } = await import("@/lib/wallet/wallet-settings");
    await resetAppToDefaults();
    expect(await getCoinEarnPct()).toBe(0);
    await setCoinEarnPct(10);
    expect(await getCoinEarnPct()).toBe(10);
    await setCoinEarnPct(2.5);
    expect(await getCoinEarnPct()).toBe(2.5);
  });

  it("refuses values outside 0-100 or with more than 2 decimals", async () => {
    const { setCoinEarnPct } = await import("@/lib/wallet/wallet-settings");
    await expect(setCoinEarnPct(101)).rejects.toThrow(/at most 2 decimals/);
    await expect(setCoinEarnPct(-1)).rejects.toThrow(/at most 2 decimals/);
    await expect(setCoinEarnPct(2.555)).rejects.toThrow(/at most 2 decimals/);
  });
});

describe("referral settings", () => {
  afterAll(restoreAppSingleton);

  it("defaults to flat, both values 0, no cap", async () => {
    const { getReferralSettings } = await import("@/lib/referrals/referral-settings");
    await resetAppToDefaults();
    await db.update(app).set({ referralMode: "flat", referralReferrerValue: 0, referralFriendValue: 0, referralMaxPerReferrer: null });
    const { sharedCache } = await import("@/lib/cache");
    await sharedCache("app-settings").evictAll();
    expect(await getReferralSettings()).toEqual({ mode: "flat", referrerValue: 0, friendValue: 0, maxPerReferrer: null });
  });

  it("round-trips what admin saves", async () => {
    const { getReferralSettings, setReferralSettings } = await import("@/lib/referrals/referral-settings");
    await setReferralSettings({ mode: "pct", referrerValue: 10, friendValue: 5, maxPerReferrer: 3 });
    expect(await getReferralSettings()).toEqual({ mode: "pct", referrerValue: 10, friendValue: 5, maxPerReferrer: 3 });
  });

  it("refuses a percent over 100 and a cap of 0", async () => {
    const { setReferralSettings } = await import("@/lib/referrals/referral-settings");
    const { ValidationError } = await import("@foundry/commons");
    await expect(setReferralSettings({ mode: "pct", referrerValue: 150, friendValue: 0, maxPerReferrer: null })).rejects.toBeInstanceOf(ValidationError);
    await expect(setReferralSettings({ mode: "flat", referrerValue: 10, friendValue: 10, maxPerReferrer: 0 })).rejects.toBeInstanceOf(ValidationError);
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveryFrequencies, trialSettings } = await import("@/db/schema");
const { getTrialSettings, setTrialSettings } = await import("../trial-settings.service");
const { seedHealth, resetQuantity: resetFixtures } = await import("@/lib/menu/__tests__/quantity-fixtures");
// The fixture drops its delivery options, which a trial row points at.
const resetQuantity = async () => {
  await db.delete(trialSettings);
  await resetFixtures();
};

describe("getTrialSettings", () => {
  beforeEach(() => db.delete(trialSettings));
  afterAll(() => db.delete(trialSettings));

  it("a franchise with no row of its own uses the app-wide row (admin saves from /dashboard with no org)", async () => {
    const [f] = await db.select({ key: deliveryFrequencies.key }).from(deliveryFrequencies).where(eq(deliveryFrequencies.active, true)).limit(1);
    await setTrialSettings({ frequencyKey: f!.key, maxDays: 1 }, null);

    expect((await getTrialSettings(null)).maxDays).toBe(1);
    expect((await getTrialSettings("org_without_own_row")).maxDays).toBe(1);
  });

  it("keeps each food category to its own row", async () => {
    const [f] = await db.select({ id: deliveryFrequencies.id, key: deliveryFrequencies.key }).from(deliveryFrequencies).where(eq(deliveryFrequencies.key, "5_day"));
    await db.insert(trialSettings).values({ foodCategory: "healthy", deliveryFrequencyId: f!.id, maxDays: 9 });
    expect((await getTrialSettings()).maxDays).toBeNull();

    await setTrialSettings({ frequencyKey: f!.key, maxDays: 2 });

    expect((await getTrialSettings()).maxDays).toBe(2);
    expect((await getTrialSettings(null, "healthy")).maxDays).toBe(9);
    expect((await db.select().from(trialSettings)).map((r) => [r.foodCategory, r.maxDays]).sort()).toEqual([["healthy", 9], ["tiffin", 2]]);
  });

  it("refuses a delivery option of another food category", async () => {
    await expect(setTrialSettings({ frequencyKey: "5_day", maxDays: 1 }, null, "healthy")).rejects.toThrow("Pick an active delivery frequency");
  });

  it("a healthy trial max may exceed 5 but not the weekly max", async () => {
    await seedHealth();
    try {
      await setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 7, minUnits: 3 }, null, "healthy");
      expect(await getTrialSettings(null, "healthy")).toMatchObject({ maxDays: 7, minUnits: 3, weekdays: ["sun"] });
      await expect(setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 15 }, null, "healthy")).rejects.toThrow("Max meals must be 1 to 14 for this food category");
    } finally {
      await resetQuantity();
    }
  });

  it("min above max is refused for both orderings", async () => {
    await expect(setTrialSettings({ frequencyKey: "5_day", maxDays: 3, minUnits: 4 }, null)).rejects.toThrow("The trial minimum can't be above the maximum");
    await seedHealth();
    try {
      await expect(setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 5, minUnits: 6 }, null, "healthy")).rejects.toThrow("The trial minimum can't be above the maximum");
    } finally {
      await resetQuantity();
    }
  });

  it("a days category takes no trial minimum, since the pickers cannot carry it", async () => {
    await expect(setTrialSettings({ frequencyKey: "5_day", maxDays: 3, minUnits: 2 }, null)).rejects.toThrow("Trial minimums are for meal categories");
  });

  it("the Indian row reads minUnits null and keeps its days cap", async () => {
    await setTrialSettings({ frequencyKey: "5_day", maxDays: 3 }, null);
    expect(await getTrialSettings(null)).toMatchObject({ maxDays: 3, minUnits: null });
    await expect(setTrialSettings({ frequencyKey: "5_day", maxDays: 6 }, null)).rejects.toThrow("Max days must be 1 to 5 for this delivery frequency");
  });

  it("turning trials off clears the minimum", async () => {
    await seedHealth();
    try {
      await setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 7, minUnits: 3 }, null, "healthy");
      await setTrialSettings({ frequencyKey: null, maxDays: null }, null, "healthy");
      expect(await getTrialSettings(null, "healthy")).toMatchObject({ maxDays: null, minUnits: null });
      expect((await db.select().from(trialSettings).where(eq(trialSettings.foodCategory, "healthy")))[0]).toMatchObject({ maxDays: null, minUnits: null });
    } finally {
      await resetQuantity();
    }
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveryFrequencies, trialSettings } = await import("@/db/schema");
const { getTrialSettings, setTrialSettings } = await import("../trial-settings.service");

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
});

// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { mealSizes } = await import("@/db/schema");
const { invalidateCatalogSnapshot, loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { priceSubscription } = await import("@/lib/pricing/engine");
const { setTrialSettings } = await import("../trial-settings.service");
const { quoteTrial } = await import("../quote");
const { resetQuantity, seedHealth, startSunday } = await import("@/lib/menu/__tests__/quantity-fixtures");

async function setup() {
  const health = await seedHealth();
  await db.update(mealSizes).set({ trial: true }).where(eq(mealSizes.id, health.mealSizeId));
  await setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 6, minUnits: 2 }, null, "healthy");
  await invalidateCatalogSnapshot();
  const snap = await loadCatalogSnapshot();
  const meal = snap.mealSizes.find((m) => m.key === "fx-health-meal")!;
  const sel = { mealSizeId: meal.publicId, frequencyKey: "fx-health-sun", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: startSunday() };
  return { snap, sel };
}

describe("meal trial quote", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("a 5-meal Health trial is one delivery of 5 meals with one delivery fee and no plan discounts", async () => {
    const { snap, sel } = await setup();
    const q = await quoteTrial(snap, { ...sel, trialDays: 5 });
    expect(q).toMatchObject({ length: 1, dates: [sel.startDate], eatingDays: [], unitsPerDelivery: [5], durationWeeks: 1 });
    const r = priceSubscription(q.pricingSelections, q.catalog);
    expect(r.lineItems[0]!.label).toBe("Meals (5 × $15.00)");
    expect(r.tiffinCount).toBe(5);
    expect(r.deliveryCount).toBe(1);
    expect(q.catalog.discounts).toEqual([]);
  });

  it("refuses a meal count outside min..max", async () => {
    const { snap, sel } = await setup();
    await expect(quoteTrial(snap, { ...sel, trialDays: 1 })).rejects.toThrow("Choose 2 to 6 meals");
    await expect(quoteTrial(snap, { ...sel, trialDays: 7 })).rejects.toThrow("Choose 2 to 6 meals");
    await expect(quoteTrial(snap, { ...sel, trialDays: 2.5 })).rejects.toThrow("Choose 2 to 6 meals");
  });

  it("refuses a start that is not a send day", async () => {
    const { snap, sel } = await setup();
    const monday = new Date(`${sel.startDate}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() + 1);
    await expect(quoteTrial(snap, { ...sel, trialDays: 3, startDate: monday.toISOString().slice(0, 10) })).rejects.toThrow("A trial can't be sent on that day");
  });
});

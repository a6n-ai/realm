// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, mealSizes, orders } = await import("@/db/schema");
const { ensureSystemUser } = await import("@/db/test-helpers");
const { invalidateCatalogSnapshot, loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { materializeDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { setTrialSettings } = await import("@/lib/trial/trial-settings.service");
const { createOrder } = await import("../create-order");
const { payOrder, resetQuantity, seedHealth, startSunday } = await import("@/lib/menu/__tests__/quantity-fixtures");

let n = 0;
const contact = () => ({ email: `qty-${++n}@test.invalid`, fullName: "Meal Buyer", phone: `+1647555${String(1000 + n)}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" });

async function healthInput(over: Record<string, unknown> = {}, trial = false) {
  await seedHealth();
  await ensureSystemUser();
  const snap = await loadCatalogSnapshot();
  const meal = snap.mealSizes.find((m) => m.key === "fx-health-meal")!;
  return {
    planKey: "fx-health",
    selections: { mealSizeId: meal.publicId, frequencyKey: trial ? "fx-health-sun" : "fx-health-sun-wed", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: startSunday(), unitsPerDelivery: [4, 3], ...over },
    contact: contact(),
  } as never;
}
const orderRow = async (publicId: string) => (await db.select().from(orders).where(eq(orders.publicId, publicId)))[0]!;

describe("createOrder for a meal category", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("every order in a quantity category is saved as quantity with its split and total meals", async () => {
    const { publicId } = await createOrder(await healthInput(), {});
    expect(await orderRow(publicId)).toMatchObject({ ordering: "quantity", unitsPerDelivery: [4, 3], eatingDays: null, tiffinCount: 28, persons: 1, includeSunday: false, includeSaturday: false, trialLength: null });
  });

  it("the order's deliveries carry the split after payment", async () => {
    const { publicId } = await createOrder(await healthInput(), {});
    const order = await payOrder((await orderRow(publicId)).id);
    await db.transaction((tx) => materializeDeliveries(tx, order));
    const rows = await db.select({ units: deliveries.tiffinUnits, date: deliveries.deliveryDate }).from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(deliveries.deliveryDate);
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.units)).toEqual([3, 4, 3, 4, 3, 4, 3, 4]);
    expect(rows.reduce((s, r) => s + r.units, 0)).toBe(28);
  });

  it("a days order that sends a split is rejected and writes nothing", async () => {
    const snap = await loadCatalogSnapshot();
    const input = {
      planKey: "veg",
      selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "small_thali")!.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, unitsPerDelivery: [5], startDate: nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10) },
      contact: contact(),
    } as never;
    await ensureSystemUser();
    await expect(createOrder(input, {})).rejects.toThrow("A plan by eating days has no meal split");
    expect(await db.select({ id: orders.id }).from(orders)).toHaveLength(0);
  });

  it("add-ons are refused", async () => {
    await expect(createOrder(await healthInput({ addonSelections: [{ key: "raita", qty: 1 }] }), {})).rejects.toThrow("A meal plan can't take add-ons");
  });

  it("a split of the wrong length is refused", async () => {
    await expect(createOrder(await healthInput({ unitsPerDelivery: [7] }), {})).rejects.toThrow("Choose meals for each delivery day");
  });

  it("eating days and weekend flags sent with a meal plan are not stored", async () => {
    const { publicId } = await createOrder(await healthInput({ eatingDays: ["mon", "sat"], includeSaturday: true, includeSunday: true }), {});
    expect(await orderRow(publicId)).toMatchObject({ eatingDays: null, includeSaturday: false, includeSunday: false, tiffinCount: 28 });
  });

  it("persons sent as 2 are stored as 1", async () => {
    const { publicId } = await createOrder(await healthInput({ persons: 2 }), {});
    expect(await orderRow(publicId)).toMatchObject({ persons: 1, tiffinCount: 28 });
  });

  it("a trial makes one delivery with one delivery fee", async () => {
    const health = await seedHealth();
    await db.update(mealSizes).set({ trial: true }).where(eq(mealSizes.id, health.mealSizeId));
    await setTrialSettings({ frequencyKey: "fx-health-sun", maxDays: 6, minUnits: 2 }, null, "healthy");
    await invalidateCatalogSnapshot();
    const { publicId } = await createOrder(await healthInput({ trialDays: 5, unitsPerDelivery: undefined, durationWeeks: 1 }, true), {});
    const row = await orderRow(publicId);
    expect(row).toMatchObject({ ordering: "quantity", trialLength: 1, unitsPerDelivery: [5], tiffinCount: 5, eatingDays: null });
    const order = await payOrder(row.id);
    await db.transaction((tx) => materializeDeliveries(tx, order));
    const rows = await db.select({ units: deliveries.tiffinUnits }).from(deliveries).where(eq(deliveries.orderId, row.id));
    expect(rows).toEqual([{ units: 5 }]);
  });
});

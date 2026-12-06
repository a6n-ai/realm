import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { addDaysIso } from "@foundry/commons/util/dates";
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, menuItems } = await import("@/db/schema");
const { listDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { listUnfixable, nextMealCutoff, runMealFill } = await import("../meal-fill.service");
const { makeQuantityOrder, paidDayDelivery, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

const ZERO = { checked: 0, filled: 0, valid: 0, skipped: 0, unfixable: 0, failed: 0 };
const picks = () => db.select().from(deliveryDishPicks);
const setCutoff = (deliveryId: bigint, cutoffAt: number) => db.update(deliveries).set({ cutoffAt }).where(eq(deliveries.id, deliveryId));
const past = () => Date.now() - 1000;
async function mealDelivery(o: { split?: number[]; weekdays?: ("sun" | "wed")[] } = {}) {
  const order = await makeQuantityOrder({ split: o.split ?? [7], weekdays: o.weekdays ?? ["sun"] });
  return { order, deliveries: await listDeliveries(order.id) };
}
const totalOf = async (deliveryId: bigint) => (await picks()).filter((r) => r.deliveryId === deliveryId).reduce((n, r) => n + r.quantity + r.autoQuantity, 0);

describe("meal-fill service", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("is a no-op with only Indian orders", async () => {
    const day = await paidDayDelivery(startSunday());
    await db.update(deliveries).set({ cutoffAt: past() }).where(eq(deliveries.orderId, day.id));
    expect(await runMealFill()).toEqual(ZERO);
    expect(await picks()).toEqual([]);
  });

  it("fills every open meal delivery past its cutoff, once", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const a = (await mealDelivery()).deliveries[0]!;
    const b = (await mealDelivery()).deliveries[0]!;
    await setCutoff(a.id, past());
    await setCutoff(b.id, past());
    expect(await runMealFill()).toMatchObject({ checked: 2, filled: 2, valid: 0 });
    expect(await totalOf(a.id)).toBe(a.tiffinUnits);
    expect(await totalOf(b.id)).toBe(b.tiffinUnits);
    expect(await runMealFill()).toMatchObject({ checked: 2, filled: 0, valid: 2 });
  });

  it("leaves a delivery before its cutoff alone", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    await mealDelivery();
    expect(await runMealFill()).toEqual(ZERO);
    expect(await picks()).toEqual([]);
  });

  it("takes a delivery whose cutoff is exactly now", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const [d] = (await mealDelivery()).deliveries;
    const now = Date.now();
    await setCutoff(d!.id, now);
    expect(await runMealFill(now)).toMatchObject({ checked: 1, filled: 1 });
  });

  it("repairs an amend: a dish dropped from the menu is refilled", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const [d] = (await mealDelivery()).deliveries;
    const [d0] = health.dishIds;
    await db.insert(deliveryDishPicks).values({ deliveryId: d!.id, dishId: d0!, quantity: 3 });
    await db.delete(menuItems).where(eq(menuItems.dishId, d0!));
    await setCutoff(d!.id, past());
    expect(await runMealFill()).toMatchObject({ checked: 1, filled: 1 });
    expect((await picks()).some((r) => r.dishId === d0)).toBe(false);
    expect(await totalOf(d!.id)).toBe(d!.tiffinUnits);
  });

  it("counts no-menu and over as unfixable and lists them", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const over = (await mealDelivery()).deliveries[0]!;
    await db.insert(deliveryDishPicks).values({ deliveryId: over.id, dishId: health.dishIds[0]!, quantity: over.tiffinUnits + 2 });
    await setCutoff(over.id, past());
    // A delivery two weeks later falls in a week with no released menu.
    const noMenu = (await mealDelivery()).deliveries[0]!;
    await db.update(deliveries).set({ cutoffAt: past(), deliveryDate: addDaysIso(startSunday(), 14) }).where(eq(deliveries.id, noMenu.id));
    expect(await runMealFill()).toMatchObject({ checked: 2, unfixable: 2, filled: 0 });
    const listed = await listUnfixable("all");
    expect(listed.map((l) => [l.deliveryId, l.state]).sort()).toEqual([[over.id, "over"], [noMenu.id, "no-menu"]].sort());
    expect(listed.every((l) => l.orderPublicId.length > 0)).toBe(true);
    expect(await listUnfixable([])).toEqual([]);
  });

  it("listUnfixable never writes", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const [d] = (await mealDelivery()).deliveries;
    await setCutoff(d!.id, past());
    expect(await listUnfixable("all")).toEqual([]);
    expect(await picks()).toEqual([]);
  });

  it("nextMealCutoff returns the earliest future cutoff, or null", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    const now = Date.now();
    expect(await nextMealCutoff(now)).toBeNull();
    const [a, b] = (await mealDelivery({ split: [3, 4], weekdays: ["wed", "sun"] })).deliveries;
    await setCutoff(a!.id, now + 5 * 60_000);
    await setCutoff(b!.id, now + 2 * 3_600_000);
    expect(await nextMealCutoff(now)).toBe(now + 5 * 60_000);
    await setCutoff(a!.id, now);
    expect(await nextMealCutoff(now)).toBe(now + 2 * 3_600_000);
  });
});

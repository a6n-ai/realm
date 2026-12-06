// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks, dishes, orders } = await import("@/db/schema");
const { ensureSystemUser } = await import("@/db/test-helpers");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { materializeDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { createOrder } = await import("@/lib/orders/create-order");
const { menuService } = await import("../menu.service");
const { payOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

let n = 0;
async function setup() {
  const health = await seedHealth();
  await ensureSystemUser();
  const published = await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes).where(inArray(dishes.id, health.dishIds));
  const pid = (i: number) => published.find((d) => d.id === health.dishIds[i])!.publicId;
  // Week one is released with the first two dishes; the next week is not.
  await releaseHealthWeek(startSunday(), health.dishIds.slice(0, 2));
  await menuService.evictPublishedCache();
  const snap = await loadCatalogSnapshot();
  const input = (dishPicks: unknown) => ({
    planKey: "fx-health",
    selections: { mealSizeId: snap.mealSizes.find((m) => m.key === "fx-health-meal")!.publicId, frequencyKey: "fx-health-sun-wed", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 2, startDate: startSunday(), unitsPerDelivery: [4, 3], dishPicks },
    contact: { email: `dp-${++n}@test.invalid`, fullName: "Meal Buyer", phone: `+1647556${String(1000 + n)}`, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  }) as never;
  return { pid, input };
}
const countOrders = async () => (await db.select({ id: orders.id }).from(orders)).length;

describe("dish choices at checkout", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it.each([
    ["not an array", { a: 1 }],
    ["non-string dishId", [{ delivery: 0, dishId: 5, quantity: 1 }]],
    ["NaN quantity", [{ delivery: 0, dishId: "dsh_x", quantity: Number.NaN }]],
    ["negative", [{ delivery: 0, dishId: "dsh_x", quantity: -1 }]],
    ["fraction", [{ delivery: 0, dishId: "dsh_x", quantity: 1.5 }]],
    ["index out of range", [{ delivery: 9, dishId: "dsh_x", quantity: 1 }]],
    ["an entry that is not an object", [7]],
    ["over 200 entries", Array.from({ length: 201 }, () => ({ delivery: 0, dishId: "dsh_x", quantity: 0 }))],
  ])("refuses %s, and createOrder writes no order", async (_, picks) => {
    const { input } = await setup();
    await expect(createOrder(input(picks), {})).rejects.toThrow("Invalid dish choices");
    expect(await countOrders()).toBe(0);
  });

  it("refuses more meals than a delivery carries", async () => {
    const { pid, input } = await setup();
    await expect(createOrder(input([{ delivery: 0, dishId: pid(0), quantity: 4 }]), {})).rejects.toThrow("Too many meals chosen for one delivery");
    expect(await countOrders()).toBe(0);
  });

  it("sums a repeated dish, drops unlisted dishes and stores public ids", async () => {
    const { pid, input } = await setup();
    const { publicId } = await createOrder(input([
      { delivery: 0, dishId: pid(0), quantity: 1 }, { delivery: 0, dishId: pid(0), quantity: 1 },
      { delivery: 0, dishId: pid(4), quantity: 1 }, { delivery: 2, dishId: pid(0), quantity: 1 }, { delivery: 0, dishId: pid(1), quantity: 0 },
    ]), {});
    // With no payment rail the order is paid at once, so the held copy has already moved onto the deliveries.
    const [order] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    const rows = await db.select({ date: deliveries.deliveryDate, dishId: deliveryDishPicks.dishId, quantity: deliveryDishPicks.quantity })
      .from(deliveryDishPicks).innerJoin(deliveries, eq(deliveries.id, deliveryDishPicks.deliveryId)).where(eq(deliveries.orderId, order!.id));
    const [first] = await db.select({ date: deliveries.deliveryDate }).from(deliveries).where(eq(deliveries.orderId, order!.id)).orderBy(deliveries.deliveryDate).limit(1);
    expect(rows).toEqual([{ date: first!.date, dishId: (await db.select({ id: dishes.id }).from(dishes).where(eq(dishes.publicId, pid(0))))[0]!.id, quantity: 2 }]);
  });

  it("after payment the draft moves to the deliveries and the held copy is cleared", async () => {
    const { pid, input } = await setup();
    const { publicId } = await createOrder(input([{ delivery: 0, dishId: pid(0), quantity: 2 }]), {});
    const [created] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    const order = await payOrder(created!.id);
    await db.transaction((tx) => materializeDeliveries(tx, order));
    const [first] = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id)).orderBy(deliveries.deliveryDate).limit(1);
    const picks = await db.select({ quantity: deliveryDishPicks.quantity }).from(deliveryDishPicks).where(eq(deliveryDishPicks.deliveryId, first!.id));
    expect(picks).toEqual([{ quantity: 2 }]);
    const [after] = await db.select({ draft: orders.draftDishPicks }).from(orders).where(eq(orders.id, order.id));
    expect(after!.draft).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";
import { db } from "@/db/client";
import { deleteNonSystemUsers, ensureSystemUser } from "@/db/test-helpers";
import { deliveries, deliveryDishPicks, discounts, dishes, inquiries, inquiryActivities, ledgerEntries, orderActivities, orders, payments } from "@/db/schema";
import { loadCatalogSnapshot } from "@/lib/catalog/load";

vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
const { createOrder } = await import("@/lib/orders/create-order");

async function reset() {
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(inquiryActivities);
  await db.delete(inquiries);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

const violates = (name: string) => (e: unknown) => {
  const err = e as { message?: string; cause?: { message?: string } };
  expect(`${err.message} ${err.cause?.message}`).toContain(name);
};

describe("quantity order schema", () => {
  let publicId = "";
  beforeAll(async () => {
    await reset();
    await ensureSystemUser();
    const snap = await loadCatalogSnapshot();
    const size = snap.mealSizes.find((m) => m.key === "small_thali")!;
    const startDate = nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10);
    ({ publicId } = await createOrder({
      planKey: "veg",
      selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate },
      contact: { email: "qty-schema@test.invalid", fullName: "Web Buyer", phone: "+16475550921", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
    } as never, {}));
  });
  afterAll(reset);

  const set = (values: Partial<typeof orders.$inferInsert>) => db.update(orders).set(values).where(eq(orders.publicId, publicId));

  it("keeps a days order without a split", async () => {
    const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    expect([o!.ordering, o!.unitsPerDelivery]).toEqual(["days", null]);
  });

  it("refuses a quantity order with no split", async () => {
    await set({ ordering: "quantity" }).then(() => expect.fail("accepted a null split"), violates("orders_quantity_has_split"));
    await set({ ordering: "quantity", unitsPerDelivery: [] }).then(() => expect.fail("accepted an empty split"), violates("orders_quantity_has_split"));
    await set({ ordering: "quantity", unitsPerDelivery: [3] });
  });

  it("refuses negative pick counts and drops picks with their delivery", async () => {
    const [delivery] = await db.select({ id: deliveries.id }).from(deliveries).limit(1);
    const [dish] = await db.select({ id: dishes.id }).from(dishes).limit(1);
    const pick = { deliveryId: delivery!.id, dishId: dish!.id };
    await db.insert(deliveryDishPicks).values({ ...pick, quantity: -1 }).then(() => expect.fail("accepted -1"), violates("delivery_dish_picks_quantity"));
    await db.insert(deliveryDishPicks).values({ ...pick, quantity: 2 });
    await db.delete(deliveries).where(eq(deliveries.id, delivery!.id));
    expect(await db.select().from(deliveryDishPicks)).toEqual([]);
  });

  it("reads every seeded discount as tiffin", async () => {
    const rows = await db.select({ c: discounts.foodCategory }).from(discounts);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.c))).toEqual(new Set(["tiffin"]));
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deliveries, deliveryDishPicks } = await import("@/db/schema");
const { listDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { clearRemovedDishes } = await import("../meal-picks.service");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

describe("clearRemovedDishes", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("clears a removed dish from open deliveries only", async () => {
    const health = await seedHealth();
    const weekId = await releaseHealthWeek(startSunday(), health.dishIds);
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["wed", "sun"] });
    const [open, delivered] = await listDeliveries(order.id);
    const [d0, d1] = health.dishIds;
    await db.insert(deliveryDishPicks).values([open!, delivered!].flatMap((x) => [{ deliveryId: x.id, dishId: d0!, quantity: 1 }, { deliveryId: x.id, dishId: d1!, quantity: 1 }]));
    await db.update(deliveries).set({ optimoCompletionStatus: "success" }).where(eq(deliveries.id, delivered!.id));

    await db.transaction((tx) => clearRemovedDishes(tx, weekId, [d0!]));

    const left = await db.select().from(deliveryDishPicks);
    const dishesOf = (id: bigint) => left.filter((r) => r.deliveryId === id).map((r) => r.dishId).sort();
    expect(dishesOf(open!.id)).toEqual([d1]);
    expect(dishesOf(delivered!.id)).toEqual([d0, d1].sort());
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("../meal-picks.service", async (orig) => {
  const actual = await orig<typeof import("../meal-picks.service")>();
  let first = true;
  return {
    ...actual,
    fillDelivery: async (tx: Parameters<typeof actual.fillDelivery>[0], id: bigint) => {
      if (first) { first = false; throw new Error("boom"); }
      return actual.fillDelivery(tx, id);
    },
  };
});
const { db } = await import("@/db/client");
const { deliveries } = await import("@/db/schema");
const { listDeliveries } = await import("@/lib/deliveries/deliveries.service");
const { runMealFill } = await import("../meal-fill.service");
const { makeQuantityOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

describe("meal-fill with one failing delivery", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);
  it("one failing delivery does not stop the rest", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    for (let i = 0; i < 2; i++) {
      const order = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
      const [d] = await listDeliveries(order.id);
      await db.update(deliveries).set({ cutoffAt: Date.now() - 1000 }).where(eq(deliveries.id, d!.id));
    }
    expect(await runMealFill()).toMatchObject({ checked: 2, failed: 1, filled: 1 });
  });
});

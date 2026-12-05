import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries } from "@/db/schema";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { loadKitchenCounts } = await import("../kitchen-counts");
const { makeQuantityOrder, paidDayDelivery, resetQuantity } = await import("../../menu/__tests__/quantity-fixtures");

describe("kitchen counts", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("counts delivered tiffins, never meals", async () => {
    const before = (await loadKitchenCounts())!.tiffins;
    const meals = await makeQuantityOrder({ split: [7], weekdays: ["sun"] });
    await db.update(deliveries).set({ deliveryDate: "2020-01-05" }).where(eq(deliveries.orderId, meals.id));
    expect((await loadKitchenCounts())!.tiffins).toBe(before);
    await paidDayDelivery("2020-01-06");
    expect((await loadKitchenCounts())!.tiffins).toBe(before + 1);
  });
});

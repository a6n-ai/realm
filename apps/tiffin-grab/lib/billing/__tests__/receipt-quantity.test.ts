// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { loadReceipt } = await import("../receipt");
const { paidMealDelivery, resetQuantity } = await import("../../menu/__tests__/quantity-fixtures");

describe("receipt of a meal plan", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("counts meals", async () => {
    const { order } = await paidMealDelivery();
    expect((await loadReceipt(order.publicId))!.plan).toMatchObject({ tiffins: 7, unit: "meal" });
  });
});

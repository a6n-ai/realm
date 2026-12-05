import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { readOrderPrefill } = await import("../order-prefill.service");
const { makeQuantityOrder, resetQuantity } = await import("../../menu/__tests__/quantity-fixtures");

describe("prefill from a meal order", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("carries the way it orders and its split", async () => {
    const order = await makeQuantityOrder({ split: [3, 4], weekdays: ["sun", "wed"] });
    expect(await readOrderPrefill(order.publicId)).toMatchObject({ ordering: "quantity", unitsPerDelivery: [3, 4] });
  });
});

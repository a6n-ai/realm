import { describe, expect, it } from "vitest";
import type { CreateOrderInput } from "@/lib/orders/create-order";
import { createdOrderFacts } from "../created-order-details";

const catalog = {
  plans: [{ key: "veg", name: "Veg" }],
  mealSizes: [{ id: "std", name: "Standard" }],
  frequencies: [{ key: "weekdays", name: "Weekdays" }, { key: "trial", name: "Trial" }],
};
const order = (selections: Record<string, unknown>) =>
  ({
    planKey: "veg",
    selections: { mealSizeId: "std", durationWeeks: 4, startDate: "2026-11-02", ...selections },
    contact: { fullName: "Asha Rao", phone: "555", email: "a@b.co", addressLine: "1 Main St", city: "Toronto", postalCode: "M5V 1A1" },
  }) as unknown as CreateOrderInput;

describe("createdOrderFacts", () => {
  it("pins the Indian schedule line", () => {
    const facts = createdOrderFacts("SUB-1", order({ frequencyKey: "weekdays", eatingDays: ["mon", "wed"] }), catalog, null, {});
    expect(facts.schedule).toBe("4 weeks · Weekdays · eating Mon, Wed");
  });

  it("pins the Indian trial schedule line", () => {
    const facts = createdOrderFacts("SUB-1", order({ frequencyKey: "trial", eatingDays: [], trialDays: 2 }), catalog, null, {});
    expect(facts.schedule).toBe("2 trial days · Trial");
  });
});

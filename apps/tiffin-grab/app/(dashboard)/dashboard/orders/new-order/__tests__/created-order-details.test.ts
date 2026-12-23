import { describe, expect, it } from "vitest";
import type { CreateOrderInput } from "@/lib/orders/create-order.d1";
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

  it("shows a meal plan's weekly meals and split", () => {
    const mealCatalog = {
      plans: [{ key: "fx", name: "Fx", foodCategory: "healthy" }],
      mealSizes: [{ id: "std", name: "Standard" }],
      frequencies: [{ key: "sun_wed", name: "Fx Sun and Wed", weekdays: ["sun", "wed"] }, { key: "trial", name: "Fx Sunday", weekdays: ["sun"] }],
      foodCategories: [{ key: "healthy", ordering: "quantity" as const }],
    };
    const o = { ...order({ frequencyKey: "sun_wed", eatingDays: [], unitsPerDelivery: [3, 4] }), planKey: "fx" };
    expect(createdOrderFacts("SUB-1", o, mealCatalog, null, {}).schedule).toBe("4 weeks · Fx Sun and Wed · 7 meals a week (Wed 3 · Sun 4)");
    const t = { ...order({ frequencyKey: "trial", eatingDays: [], trialDays: 5 }), planKey: "fx" };
    expect(createdOrderFacts("SUB-1", t, mealCatalog, null, {}).schedule).toBe("5 trial meals · Fx Sunday");
  });
});

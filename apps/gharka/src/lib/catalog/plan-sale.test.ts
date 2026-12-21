import { describe, expect, it } from "vitest";
import { planSale } from "./plan-sale";

const ready = { active: true, sizes: [{ active: true }], categories: ["lunch"], dishes: 3 };

describe("planSale", () => {
  it("is on sale when nothing is missing", () => {
    expect(planSale(ready, 1)).toEqual({ state: "on_sale", needs: [] });
  });
  it("lists every missing piece", () => {
    const { state, needs } = planSale({ active: true, sizes: [{ active: false }], categories: [], dishes: 0 }, 0);
    expect(state).toBe("not_on_sale");
    expect(needs.map((n) => n.to)).toEqual(["plans", "meal-sizes", "plans", "dishes"]);
  });
  it("asks for a dish per category with none, and stays on sale while something else sells", () => {
    const lunch = [{ category: "Lunch", sizes: ["Small", "Large"], vegOnly: false }];
    expect(planSale(ready, 2, lunch)).toEqual({ state: "on_sale", needs: [{ text: "Offer a Lunch dish to this plan. Lunch is not sold on Small, Large until then", how: expect.stringContaining("Open Dishes and open a Lunch dish"), to: "dishes" }] });
    expect(planSale(ready, 0, lunch).state).toBe("not_on_sale");
    expect(planSale(ready, 0, lunch).needs).toHaveLength(1);
  });
  it("adds warnings as steps without taking the plan off sale", () => {
    const picture = { text: "Add a picture", how: "Upload one", to: "plans" as const };
    expect(planSale(ready, 2, [], [picture])).toEqual({ state: "on_sale", needs: [picture] });
    const size = { text: "Small cannot be ordered", how: "Add a lunch", to: "meal-sizes" as const };
    expect(planSale(ready, 0, [], [size])).toEqual({ state: "not_on_sale", needs: [size] });
  });
  it("needs a meal size and a dish separately", () => {
    expect(planSale(ready, 0).needs.map((n) => n.to)).toEqual(["meal-sizes"]);
    expect(planSale({ ...ready, dishes: 0 }, 2).needs.map((n) => n.to)).toEqual(["dishes"]);
  });
  it("a retired plan asks for nothing", () => {
    expect(planSale({ ...ready, active: false, dishes: 0 }, 0)).toEqual({ state: "retired", needs: [] });
  });
});

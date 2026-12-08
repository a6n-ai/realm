import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysIso } from "@foundry/commons/util/dates";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { menuService } = await import("../menu.service");
const { pickedMealOrder, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

describe("popular meals", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("counts chosen meals on scheduled deliveries by dish name", async () => {
    await pickedMealOrder();
    // The counts are cached per week start and category, so ask with a day no other test uses.
    const since = new Date(Date.parse(`${startSunday()}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    expect(await menuService.dishPickCounts(since, "healthy")).toEqual({ "Fx Meal 0": 2, "Fx Meal 1": 1 });
  });
});

describe("published meal week", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("says how its category orders", async () => {
    const health = await seedHealth();
    await releaseHealthWeek(startSunday(), health.dishIds);
    await menuService.evictPublishedCache();
    expect((await menuService.getPublishedWeek("healthy", addDaysIso(startSunday(), -6)))?.ordering).toBe("quantity");
  });
});

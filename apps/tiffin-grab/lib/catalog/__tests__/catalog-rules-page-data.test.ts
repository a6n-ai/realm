// @vitest-db
import { describe, expect, it } from "vitest";
import { mealRulesPageData, swapRulesPageData } from "../catalog-rules.page-data";

// Against the seeded database: rule pages hand the browser plain data keyed by public ids.
describe("catalog rule pages", () => {
  it("swap rules are plain JSON with public ids", async () => {
    const out = await swapRulesPageData();
    expect(() => JSON.stringify(out)).not.toThrow();
    for (const size of out.mealSizeOptions) expect(size.id).toMatch(/^[a-z]+_/);
    for (const pair of out.pairs) expect(pair.id).toMatch(/^[a-z]+_/);
  });

  it("meal rules are plain JSON with public ids", async () => {
    const out = await mealRulesPageData();
    expect(() => JSON.stringify(out)).not.toThrow();
    for (const dish of out.dishes) expect(dish.publicId).toMatch(/^[a-z]+_/);
  });
});

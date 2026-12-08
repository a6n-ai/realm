import { describe, expect, it } from "vitest";
import { costPer100gServed, totals } from "./nutrition";

// Values from the workbook's Ingredients and Recipe Lines sheets.
const chicken = { kcal: 1800, protein: 260, carbs: 20, fat: 75, fibre: 2, buyPerKg: 1700, yield: 720 };

describe("kitchen nutrition", () => {
  it("costs chicken curry-cut at AED 2.36 per 100 g served, as the workbook does", () => {
    expect(costPer100gServed(chicken)).toBeCloseTo(2.3611, 4);
  });

  it("scales macros and cost by the tier's grams", () => {
    const line = { gramsS: 850, gramsM: 1000, gramsL: 1150, ingredient: chicken };
    expect(totals([line], "M")).toMatchObject({ kcal: 180, protein: 26, fat: 7.5 });
    expect(totals([line], "S").kcal).toBeCloseTo(153);
    expect(totals([line, line], "L").costAed).toBeCloseTo(2 * 1.15 * 2.3611, 3);
  });
});

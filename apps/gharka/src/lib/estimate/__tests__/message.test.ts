import { describe, expect, test } from "vitest";
import { estimateMessage } from "../message";

const input = { planName: "Balanced", portion: "Medium", meals: "Lunch, Dinner", days: 26, totalAed: 1234.5, link: "https://gharka.example/q/ABCDEFGH" };

describe("estimate message", () => {
  test("greets by first name only and carries the plan, total and link", () =>
    expect(estimateMessage({ ...input, name: "  Sara Khan " })).toBe(
      "Hi Sara, here is your Gharka estimate.\n\nBalanced plan, Medium portion\nMeals: Lunch, Dinner\n26 days\nTotal: AED 1,234.50\n\nSee your plan:\nhttps://gharka.example/q/ABCDEFGH",
    ));

  test("says what VAT the total includes when VAT is on", () =>
    expect(estimateMessage({ ...input, vatBps: 500 })).toContain("Total: AED 1,234.50\nIncludes 5% VAT (AED 58.79)\n\nSee your plan:"));

  test("greets without a name when none is known", () => expect(estimateMessage({ ...input, name: "  " })).toMatch(/^Hi, here is/));
});

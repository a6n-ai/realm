import { describe, expect, test } from "vitest";
import { estimateMessage } from "../message";

const input = { planName: "Balanced", portion: "Medium", meals: "Lunch, Dinner", days: 26, totalAed: 1234.5, link: "https://gharka.example/q/ABCDEFGH" };

describe("estimate message", () => {
  test("greets by first name only and carries the plan, total and link", () =>
    expect(estimateMessage({ ...input, name: "  Sara Khan " })).toBe(
      "Hi Sara, here is your Gharka estimate.\n\nBalanced plan, Medium portion\nMeals: Lunch, Dinner\n26 days\nTotal: AED 1,234.50\n\nSee your plan:\nhttps://gharka.example/q/ABCDEFGH",
    ));

  test("greets without a name when none is known", () => expect(estimateMessage({ ...input, name: "  " })).toMatch(/^Hi, here is/));
});

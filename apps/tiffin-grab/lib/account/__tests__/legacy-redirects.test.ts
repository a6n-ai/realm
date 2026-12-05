import { describe, expect, it } from "vitest";
import { deliveriesTarget, mealsTarget } from "../legacy-redirects";

describe("old customer links", () => {
  it("keeps the whole query of the old deliveries page, repeats included", () => {
    expect(deliveriesTarget({})).toBe("/me");
    expect(deliveriesTarget({ month: "2026-12", sub: ["a", "b"] })).toBe("/me?month=2026-12&sub=a&sub=b");
  });
  it("opens the pick sheet for the old meals page, on its day", () => {
    expect(mealsTarget(undefined)).toBe("/me?action=pick");
    expect(mealsTarget("2026-12-07&x=1")).toBe("/me?action=pick&trip=2026-12-07%26x%3D1");
  });
});

import { describe, expect, it } from "vitest";
import { formatAed, fromIso, lastDelivery, offeredPlans, portionKcal, startWindow, toIso } from "./plan-builder";

describe("plan builder", () => {
  it("matches the Figma example: 26 days from Wed 9 Dec ends Thu 7 Jan", () => {
    expect(toIso(lastDelivery(fromIso("2026-12-09"), 26))).toBe("2027-01-07");
  });

  it("starts tomorrow before 9 PM Dubai, the day after once it passes, skipping Sunday", () => {
    expect(toIso(startWindow(new Date("2026-12-08T10:00:00Z")).earliest)).toBe("2026-12-09"); // 14:00 Tue
    expect(toIso(startWindow(new Date("2026-12-08T18:00:00Z")).earliest)).toBe("2026-12-10"); // 22:00 Tue
    expect(toIso(startWindow(new Date("2026-12-12T10:00:00Z")).earliest)).toBe("2026-12-14"); // Sat -> Mon
  });

  it("offers only the plans the kitchen returns, and the written-in list when it returns none", () => {
    const written = [{ id: "balanced" }, { id: "vegetarian" }];
    expect(offeredPlans(written, ["vegetarian"])).toEqual([{ id: "vegetarian" }]);
    expect(offeredPlans(written, [])).toEqual(written);
    // Keys that match no written-in plan must not leave the page with nothing to sell.
    expect(offeredPlans(written, ["keto"])).toEqual(written);
  });

  it("shows two decimals only when there are fils", () => {
    expect([93.5, 280.5, 2431, 93.1 * 10].map(formatAed)).toEqual(["AED 93.50", "AED 280.50", "AED 2,431", "AED 931"]);
  });

  it("scales a plan's Medium kcal for the other portions", () => {
    expect(["small", "medium", "large"].map((p) => portionKcal(2100, p as "small"))).toEqual(["1,785", "2,100", "2,415"]);
    expect(["small", "medium", "large"].map((p) => portionKcal(2800, p as "small"))).toEqual(["2,380", "2,800", "3,220"]);
  });
});

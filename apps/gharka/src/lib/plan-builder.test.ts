import { describe, expect, it } from "vitest";
import { dayPrice, formatAed, fromIso, lastDelivery, offeredPlans, startWindow, toIso } from "./plan-builder";

describe("plan builder", () => {
  it("matches the Figma example: 26 days from Wed 9 Dec ends Thu 7 Jan", () => {
    expect(toIso(lastDelivery(fromIso("2026-12-09"), 26))).toBe("2027-01-07");
  });

  it("starts tomorrow before 9 PM Dubai, the day after once it passes, skipping Sunday", () => {
    expect(toIso(startWindow(new Date("2026-12-08T10:00:00Z")).earliest)).toBe("2026-12-09"); // 14:00 Tue
    expect(toIso(startWindow(new Date("2026-12-08T18:00:00Z")).earliest)).toBe("2026-12-10"); // 22:00 Tue
    expect(toIso(startWindow(new Date("2026-12-12T10:00:00Z")).earliest)).toBe("2026-12-14"); // Sat -> Mon
  });

  it("prices Balanced Medium at AED 90 a day", () => {
    expect(dayPrice({ S: 79, M: 90, L: 102 }, "medium", "full") * 26).toBe(2340);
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
});

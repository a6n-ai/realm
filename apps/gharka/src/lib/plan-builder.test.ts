import { describe, expect, it } from "vitest";
import { formatAed, fromIso, lastDelivery, nextMondayStart, offeredPlans, startWindow, toIso } from "./plan-builder";
import { DEFAULT_RULES } from "./rules";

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
});

it("next Monday skips a holiday Monday and a non-delivery Monday", () => {
  // Tue 8 Dec 2026: the Monday after it is the 14th.
  const earliest = fromIso("2026-12-08");
  expect(toIso(nextMondayStart(earliest))).toBe("2026-12-14");
  expect(toIso(nextMondayStart(fromIso("2026-12-14")))).toBe("2026-12-21");
  expect(toIso(nextMondayStart(earliest, { ...DEFAULT_RULES, holidays: ["2026-12-14"] }))).toBe("2026-12-15");
  expect(toIso(nextMondayStart(earliest, { ...DEFAULT_RULES, deliveryDays: [3, 5] }))).toBe("2026-12-16");
});

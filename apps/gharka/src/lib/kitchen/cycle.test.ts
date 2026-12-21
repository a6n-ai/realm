import { expect, it } from "vitest";
import { cycleDates, cycleDay, nextCycleDate } from "./cycle";

// Rows of the workbook's 60-Day Planner: date -> cycle day.
it("matches the owner's 60-day planner, Sundays included", () => {
  expect(cycleDay("2026-09-01")).toBe(1);
  expect(cycleDay("2026-09-06")).toBe(6); // a Sunday
  expect(cycleDay("2026-09-14")).toBe(14);
  expect(cycleDay("2026-09-15")).toBe(1);
  expect(cycleDay("2026-12-08")).toBe(1); // 98 days = 7 full cycles
});

it("wraps at the length staff set", () => {
  expect(cycleDay("2026-09-07", "2026-09-01", 7)).toBe(7);
  expect(cycleDay("2026-09-08", "2026-09-01", 7)).toBe(1);
  expect(cycleDay("2026-08-31", "2026-09-01", 7)).toBe(7);
});

it("counts backwards before the start", () => {
  expect(cycleDay("2026-08-31")).toBe(14);
});

it("lists the next dates a cycle day falls on, today included", () => {
  // 2026-12-08 is day 1, so 2026-12-15 is day 8.
  expect(cycleDates(1, "2026-12-08", "2026-09-01", 14, 3)).toEqual(["2026-12-08", "2026-12-22", "2027-01-05"]);
  expect(cycleDates(8, "2026-12-08", "2026-09-01", 14, 2)).toEqual(["2026-12-15", "2026-12-29"]);
  expect(cycleDates(14, "2026-12-08", "2026-09-01", 14, 1)).toEqual(["2026-12-21"]);
  // Before the start the days still count backwards.
  expect(cycleDates(14, "2026-08-31", "2026-09-01", 14, 2)).toEqual(["2026-08-31", "2026-09-14"]);
});

it("finds the next date a dish's cycle day is served", () => {
  const start = "2026-09-01";
  // Today itself counts: 2026-12-08 is day 1.
  expect(nextCycleDate(1, "2026-12-08", start, 14)).toBe("2026-12-08");
  // After the start: 2026-12-08 is day 1, so day 8 is a week on and day 14 is 13 days on.
  expect(nextCycleDate(8, "2026-12-08", start, 14)).toBe("2026-12-15");
  expect(nextCycleDate(14, "2026-12-08", start, 14)).toBe("2026-12-21");
  // A day already passed this cycle waits for the next one.
  expect(nextCycleDate(1, "2026-12-09", start, 14)).toBe("2026-12-22");
  // Before the start the days still count backwards.
  expect(nextCycleDate(14, "2026-08-25", start, 14)).toBe("2026-08-31");
  expect(nextCycleDate(1, "2026-08-25", start, 14)).toBe("2026-09-01");
  // A shorter cycle.
  expect(nextCycleDate(3, "2026-09-01", start, 7)).toBe("2026-09-03");
});

it("has no next date for a day outside the cycle", () => {
  expect(nextCycleDate(0, "2026-12-08", "2026-09-01", 14)).toBeNull();
  expect(nextCycleDate(15, "2026-12-08", "2026-09-01", 14)).toBeNull();
});

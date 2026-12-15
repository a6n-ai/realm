import { expect, it } from "vitest";
import { cycleDates, cycleDay } from "./cycle";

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

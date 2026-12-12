import { expect, it } from "vitest";
import { cycleDay } from "./cycle";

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

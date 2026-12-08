import { describe, expect, it } from "vitest";
import { validateStartDate, earliestPlanStart, planStartDays, frequencyStartDays } from "../start-date";

const ALL = ["mon", "tue", "wed", "thu", "fri"];
// Fixed "today" = Monday 2026-06-22 for deterministic boundaries.
const today = new Date(Date.UTC(2026, 5, 22));

describe("validateStartDate", () => {
  it("accepts the next weekday after today", () => {
    expect(() => validateStartDate("2026-06-23", ALL, today)).not.toThrow(); // Tue
  });
  it("rejects a date before the next weekday (today or earlier)", () => {
    expect(() => validateStartDate("2026-06-22", ALL, today)).toThrow(); // today
    expect(() => validateStartDate("2026-06-19", ALL, today)).toThrow(); // past
  });
  it("rejects Saturday and Sunday", () => {
    expect(() => validateStartDate("2026-06-27", ALL, today)).toThrow(); // Sat
    expect(() => validateStartDate("2026-06-28", ALL, today)).toThrow(); // Sun
  });
  it("rejects a weekday not in allowedStartDays", () => {
    expect(() => validateStartDate("2026-06-23", ["mon", "wed", "fri"], today)).toThrow(
      "This plan doesn't deliver on Tuesdays. Choose a start date on Mon, Wed, Fri.",
    );
  });
  it("accepts a later allowed weekday", () => {
    expect(() => validateStartDate("2026-06-24", ["mon", "wed", "fri"], today)).not.toThrow(); // Wed
  });
  it("rejects a malformed date string", () => {
    expect(() => validateStartDate("2026/06/23", ALL, today)).toThrow();
  });
});

describe("earliestPlanStart", () => {
  const thu = new Date(Date.UTC(2026, 9, 8)); // Thu Oct 8 2026
  const weekdays = ["mon", "tue", "wed", "thu", "fri"];

  it("is tomorrow's weekday when nothing runs", () => {
    expect(earliestPlanStart(thu, weekdays, null)).toBe("2026-10-09");
  });

  it("starts after a running plan, on a day the plan starts on", () => {
    expect(earliestPlanStart(thu, weekdays, "2026-10-31")).toBe("2026-11-02"); // Sat → Mon
    expect(earliestPlanStart(thu, ["wed"], "2026-10-27")).toBe("2026-10-28");
  });

  it("ignores a running-plan bound that is already past", () => {
    expect(earliestPlanStart(thu, weekdays, "2026-10-01")).toBe("2026-10-09");
  });
});

describe("a Sunday option", () => {
  const sunday = ["sun"];
  const wed = new Date(Date.UTC(2026, 11, 2)); // Wed Dec 2 2026

  it("offers the option's delivery days, no fallback", () => {
    expect(planStartDays(sunday)).toEqual(["sun"]);
    expect(planStartDays([])).toEqual([]);
  });
  it("starts on the next Sunday: Wed Dec 2 -> Dec 6", () => {
    expect(earliestPlanStart(wed, planStartDays(sunday), null)).toBe("2026-12-06");
    expect(earliestPlanStart(wed, sunday, "2026-12-13")).toBe("2026-12-13");
  });
  it("accepts any listed Sunday, rejects other days", () => {
    expect(() => validateStartDate("2026-12-06", sunday, wed)).not.toThrow();
    expect(() => validateStartDate("2026-12-20", sunday, wed)).not.toThrow();
    expect(() => validateStartDate("2026-12-07", sunday, wed)).toThrow();
  });
  it("a Sunday start is rejected for a weekday option", () => {
    expect(() => validateStartDate("2026-12-06", ALL, wed)).toThrow();
  });
  it("rejects a Sunday that is not after today", () => {
    expect(() => validateStartDate("2026-12-06", sunday, new Date(Date.UTC(2026, 11, 6)))).toThrow();
  });
});

describe("frequencyStartDays", () => {
  it("is the option's own days, and a null weekdays row falls back to its key's days on every caller", () => {
    expect(frequencyStartDays({ key: "weekly_sun", weekdays: ["sun"] })).toEqual(["sun"]);
    expect(frequencyStartDays({ key: "tue_thu", weekdays: ["tue", "thu"] })).toEqual(["tue", "thu"]);
    expect(frequencyStartDays({ key: "mwf", weekdays: null })).toEqual(["mon", "wed", "fri"]);
    expect(frequencyStartDays({ key: "5_day", weekdays: null })).toEqual(["mon", "tue", "wed", "thu", "fri"]);
  });
});

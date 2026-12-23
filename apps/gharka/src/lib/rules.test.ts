import { expect, test } from "vitest";
import { nextCutoff } from "./clock";
import { cutoffAt, deliveryDates } from "./orders/schedule";
import { fromIso, startWindow, toIso } from "./plan-builder";
import { type BusinessRules, cutoffHourOn, DEFAULT_RULES, deliveryDaysLabel } from "./rules";

const rules = (r: Partial<BusinessRules>): BusinessRules => ({ ...DEFAULT_RULES, ...r });
const at = (iso: string) => new Date(iso);

test("defaults keep today's behaviour: Dubai, Monday to Saturday, 9 PM", () => {
  expect(cutoffAt("2026-12-10")).toBe(at("2026-12-09T17:00:00Z").getTime());
  expect(deliveryDates("2026-12-12", 3)).toEqual(["2026-12-12", "2026-12-14", "2026-12-15"]);
});

test("a dated change wins inside its range, the newest of two overlapping changes wins, and the base applies outside", () => {
  const r = rules({
    cutoffChanges: [
      { fromDate: "2026-12-10", untilDate: "2026-12-12", hour: 18, createdAt: 1 },
      { fromDate: "2026-12-11", untilDate: null, hour: 15, createdAt: 2 },
    ],
  });
  expect(cutoffHourOn("2026-12-09", r)).toBe(21);
  expect(cutoffHourOn("2026-12-10", r)).toBe(18);
  expect(cutoffHourOn("2026-12-11", r)).toBe(15);
  expect(cutoffHourOn("2026-12-20", r)).toBe(15);
  expect(cutoffAt("2026-12-10", r)).toBe(at("2026-12-09T14:00:00Z").getTime()); // 18:00 Dubai the evening before
});

test("delivery days and holidays decide what counts as a delivery", () => {
  const weekdays = rules({ deliveryDays: [1, 2, 3, 4, 5] }); // no Saturday, no Sunday
  expect(deliveryDates("2026-12-11", 3, weekdays)).toEqual(["2026-12-11", "2026-12-14", "2026-12-15"]);
  const holiday = rules({ holidays: ["2026-12-14"] });
  expect(deliveryDates("2026-12-12", 2, holiday)).toEqual(["2026-12-12", "2026-12-15"]);
});

test("the earliest first delivery follows the cutoff of the day it would land on", () => {
  const now = at("2026-12-09T10:00:00Z"); // Wednesday 14:00 Dubai
  expect(toIso(startWindow(now).earliest)).toBe("2026-12-10");
  // A change closes tomorrow at 12:00, which is already past: the earliest moves to the day after.
  const early = rules({ cutoffChanges: [{ fromDate: "2026-12-10", untilDate: "2026-12-10", hour: 12, createdAt: 1 }] });
  expect(toIso(startWindow(now, early).earliest)).toBe("2026-12-11");
  // Tomorrow is a holiday: skip it.
  expect(toIso(startWindow(now, rules({ holidays: ["2026-12-10"] })).earliest)).toBe("2026-12-11");
});

test("the business timezone, not UTC, picks today and the cutoff instant", () => {
  const karachi = rules({ timeZone: "Asia/Karachi" }); // UTC+5
  expect(cutoffAt("2026-12-10", karachi)).toBe(at("2026-12-09T16:00:00Z").getTime());
  const c = nextCutoff(at("2026-12-09T10:00:00Z"), karachi);
  expect(c.at).toBe(at("2026-12-09T16:00:00Z").getTime());
  expect(toIso(fromIso(toIso(c.forDay)))).toBe("2026-12-10");
});

test("the delivery week reads as a run when it is one, and as a list when it is not", () => {
  const label = (deliveryDays: number[]) => deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays });
  expect(label([1, 2, 3, 4, 5, 6])).toBe("Mon–Sat");
  expect(label([0, 5, 6])).toBe("Fri–Sun");
  expect(label([1, 3, 5])).toBe("Mon, Wed, Fri");
  expect(label([0, 1, 2, 3, 4, 5, 6])).toBe("every day");
});

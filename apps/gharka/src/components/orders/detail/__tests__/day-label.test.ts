import { expect, test } from "vitest";
import { dayLabel, dayStep } from "../day-label";

const day = (over = {}) => ({ id: "d", date: "2026-12-10", status: "scheduled", cutoffAt: 100, makeupFor: null, holidayId: null, ...over });

test("a day reads by its state before and after the cut-off", () => {
  expect(dayLabel(day(), "2026-12-08", 50)).toBe("Scheduled");
  expect(dayLabel(day({ makeupFor: "x" }), "2026-12-08", 50)).toBe("Added");
  expect(dayLabel(day(), "2026-12-09", 150)).toBe("Cooking");
  expect(dayLabel(day(), "2026-12-10", 150)).toBe("Today");
  expect(dayLabel(day(), "2026-12-11", 150)).toBe("Delivered");
  expect(dayLabel(day({ status: "paused" }), "2026-12-11", 150)).toBe("Paused");
  expect(dayLabel(day({ status: "cancelled" }), "2026-12-11", 150)).toBe("Cancelled");
  expect(dayLabel(day({ status: "paused", holidayId: "h" }), "2026-12-08", 50)).toBe("Kitchen closed");
});

test("progress steps follow the dates and never claim more than they know", () => {
  expect(dayStep(day(), "2026-12-08", 50)).toBe(0);
  expect(dayStep(day(), "2026-12-09", 150)).toBe(1);
  expect(dayStep(day(), "2026-12-10", 150)).toBe(2);
  expect(dayStep(day(), "2026-12-11", 150)).toBe(3);
  for (const over of [{ status: "paused" }, { status: "cancelled" }, { holidayId: "h" }]) {
    expect(dayStep(day(over), "2026-12-08", 50)).toBeNull();
  }
});

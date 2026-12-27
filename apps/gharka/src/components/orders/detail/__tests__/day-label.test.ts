import { expect, test } from "vitest";
import { dayLabel } from "../day-label";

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

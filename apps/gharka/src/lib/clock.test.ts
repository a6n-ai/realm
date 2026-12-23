import { expect, test } from "vitest";
import { formatCountdown, isDeliveryToday, nextCutoff } from "./clock";
import { toIso } from "./plan-builder";

// Dubai is UTC+4: 2026-12-09 is a Wednesday; 17:00Z is 21:00 in Dubai.
const at = (iso: string) => new Date(iso);

test("before 9 PM the cut-off is tonight, for tomorrow's delivery", () => {
  const now = at("2026-12-09T10:00:00Z"); // 14:00 Dubai
  const c = nextCutoff(now);
  expect(c.at).toBe(at("2026-12-09T17:00:00Z").getTime());
  expect(toIso(c.forDay)).toBe("2026-12-10");
});

test("after 9 PM the cut-off is tomorrow night", () => {
  const c = nextCutoff(at("2026-12-09T18:00:00Z")); // 22:00 Dubai
  expect(c.at).toBe(at("2026-12-10T17:00:00Z").getTime());
  expect(toIso(c.forDay)).toBe("2026-12-11");
});

test("Saturday evening skips Sunday: the next cut-off closes Monday, on Sunday night", () => {
  const c = nextCutoff(at("2026-12-12T10:00:00Z")); // Saturday 14:00 Dubai
  expect(toIso(c.forDay)).toBe("2026-12-14");
  expect(c.at).toBe(at("2026-12-13T17:00:00Z").getTime());
});

test("the day comes from Dubai, not UTC: 21:00 Dubai Tuesday is already 17:00Z, still Tuesday", () => {
  expect(isDeliveryToday(at("2026-12-13T21:00:00Z"))).toBe(true); // Monday 01:00 Dubai
  expect(isDeliveryToday(at("2026-12-12T21:00:00Z"))).toBe(false); // Sunday 01:00 Dubai
});

test("countdown reads hours, minutes and days", () => {
  expect(formatCountdown(0)).toBe("<1m");
  expect(formatCountdown(45 * 60_000)).toBe("45m");
  expect(formatCountdown(192 * 60_000)).toBe("3h 12m");
  expect(formatCountdown(28 * 3_600_000)).toBe("1d 4h");
});

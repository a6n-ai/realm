import { expect, test } from "vitest";
import { cutoffAt, deliveryDates, nextDeliveryAfter } from "../schedule";

test("deliveries skip Sundays", () => {
  // Sat 12 Dec, Sun 13 skipped, Mon 14.
  expect(deliveryDates("2026-12-11", 3)).toEqual(["2026-12-11", "2026-12-12", "2026-12-14"]);
  expect(deliveryDates("2026-12-09", 26).at(-1)).toBe("2027-01-07");
});

test("the cut-off is 9 PM in Dubai the evening before", () => {
  expect(new Date(cutoffAt("2026-12-10")).toISOString()).toBe("2026-12-09T17:00:00.000Z");
});

test("a make-up after Saturday lands on Monday", () => {
  expect(nextDeliveryAfter("2026-12-12")).toBe("2026-12-14");
});

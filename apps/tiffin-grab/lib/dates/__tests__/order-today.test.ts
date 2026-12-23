import { describe, expect, it, vi } from "vitest";
import { cutoffMsFor } from "@foundry/commons";
import { utcIso } from "@foundry/commons/util/dates";
import { orderToday } from "../order-today";

vi.unmock("@/lib/dates/start-date");

const tz = "America/Toronto";
const snapshot = { timezone: tz, cutoffHour: 23, weeklyCutoffs: { healthy: { weekday: "thu" as const, hour: 18 } } };
// cutoffMsFor gives the hour on the day before: this is Thu Dec 10 2026 18:00.
const thu10 = cutoffMsFor("2026-12-11", 18, tz);

describe("orderToday", () => {
  it("offers the next week until the closing hour, then the week after", () => {
    expect(utcIso(orderToday(snapshot, "healthy", thu10 - 1))).toBe("2026-12-13");
    expect(utcIso(orderToday(snapshot, "healthy", thu10))).toBe("2026-12-20");
    expect(utcIso(orderToday(snapshot, "healthy", cutoffMsFor("2026-12-14", 12, tz)))).toBe("2026-12-20");
  });

  it("keeps the daily rule for other categories", () => {
    expect(utcIso(orderToday(snapshot, "tiffin", thu10))).toBe("2026-12-10");
  });
});

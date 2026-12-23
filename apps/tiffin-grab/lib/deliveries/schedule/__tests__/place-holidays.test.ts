import { describe, expect, it } from "vitest";
import { placeHolidays, type DatedTrip } from "../delivery-dates";

const trip = (dateIso: string, day: DatedTrip["day"]): DatedTrip => ({ dateIso, day, units: 1, days: [day] });
// 2026-12-07 is a Monday.
const week = [trip("2026-12-07", "mon"), trip("2026-12-09", "wed"), trip("2026-12-14", "mon"), trip("2026-12-16", "wed")];

describe("placeHolidays", () => {
  it("leaves the plan alone with no holiday in it", () => {
    expect(placeHolidays(week, { "2026-12-25": "Christmas" })).toEqual({ trips: week, closures: [] });
  });

  it("closes a holiday trip and adds it after the last trip on a plan weekday", () => {
    const r = placeHolidays(week, { "2026-12-09": "Closed day" });
    expect(r.closures).toEqual([{ dateIso: "2026-12-09", name: "Closed day", movedTo: "2026-12-21" }]);
    expect(r.trips.map((t) => t.dateIso)).toEqual(["2026-12-07", "2026-12-14", "2026-12-16", "2026-12-21"]);
  });

  it("skips a holiday when picking the day it lands on", () => {
    const r = placeHolidays(week, { "2026-12-09": "A", "2026-12-21": "B" });
    expect(r.closures.map((c) => c.movedTo)).toEqual(["2026-12-23"]);
  });

  it("places two closed days one after the other", () => {
    const r = placeHolidays(week, { "2026-12-07": "A", "2026-12-09": "B" });
    expect(r.closures.map((c) => c.movedTo)).toEqual(["2026-12-21", "2026-12-23"]);
    expect(r.trips).toHaveLength(4);
  });
});

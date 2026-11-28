import { describe, expect, it } from "vitest";
import { addDaysIso, eachDate } from "@foundry/commons/util/dates";
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { carryTripDateIso } from "@/lib/deliveries/schedule/carry-trip";
import { tripCoverage } from "@/lib/deliveries/schedule/coverage";
import { WEEK_DAYS, planWeek, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { isWeeklyOption } from "../weekly";

const ALL = [...WEEK_DAYS] as DayOfWeek[];

describe("isWeeklyOption", () => {
  it("is true only for a single delivery day", () => {
    expect(isWeeklyOption({ weekdays: ["sun"] })).toBe(true);
    expect(isWeeklyOption({ weekdays: ["mon", "tue", "wed", "thu", "fri"] })).toBe(false);
    expect(isWeeklyOption({ weekdays: ["mon", "thu"] })).toBe(false);
    expect(isWeeklyOption({ weekdays: null })).toBe(false);
  });
});

describe("carryTripDateIso agrees with planWeek + tripCoverage", () => {
  const cases: [string, DayOfWeek[]][] = [
    ["sun", ["sun"]],
    ["mon-fri", ["mon", "tue", "wed", "thu", "fri"]],
  ];
  for (const [name, delivery] of cases) {
    it(`for ${name}`, () => {
      const week = planWeek(delivery, ALL)!;
      // Walk three weeks of drop dates; every eating date a drop covers must carry back to that drop.
      const start = "2026-12-06";
      for (const date of eachDate(start, addDaysIso(start, 20))) {
        const day = weekdayKey(parseIsoDateUtc(date)) as DayOfWeek;
        const trip = week.find((t) => t.day === day);
        if (!trip) continue;
        for (const eat of tripCoverage(date, trip.day, trip.days)) expect(carryTripDateIso(eat, delivery)).toBe(date);
      }
    });
  }
});

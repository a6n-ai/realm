import { describe, expect, it } from "vitest";
import { comingWeekStartIso, previewWeeks, subscriptionDeliveryDates, subscriptionTrips, thisWeekStartIso, tripsByWeek } from "../delivery-dates";
import { mondayOfIso } from "@foundry/commons/util/dates";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;

describe("mondayOfIso", () => {
  it("returns the Monday of the week", () => {
    expect(mondayOfIso("2026-06-24")).toBe("2026-06-22"); // Wed -> Mon
    expect(mondayOfIso("2026-06-22")).toBe("2026-06-22"); // Mon -> Mon
    expect(mondayOfIso("2026-06-28")).toBe("2026-06-22"); // Sun -> Mon
  });
});

describe("subscriptionDeliveryDates", () => {
  it("emits durationWeeks × deliveryDays.length dates, starting on/after startDate", () => {
    // Start Wed 2026-06-24, 5 weekdays, 2 weeks = 10 dates
    const r = subscriptionDeliveryDates({ startDate: "2026-06-24", durationWeeks: 2, deliveryDays: [...WEEKDAYS] });
    expect(r).toHaveLength(10);
    expect(r[0].dateIso).toBe("2026-06-24");
    expect(r[0].dayOfWeek).toBe("wed");
    expect(r[0].weekStartIso).toBe("2026-06-22");
    // last of the 10: Wed start → Wed,Thu,Fri (wk1 partial 3) then Mon..Fri (wk2 5) then Mon,Tue (2) = 10
    expect(r[r.length - 1].dateIso).toBe("2026-07-07"); // Tue
  });

  it("only includes the configured delivery weekdays", () => {
    const r = subscriptionDeliveryDates({ startDate: "2026-06-22", durationWeeks: 1, deliveryDays: ["mon", "wed", "fri"] });
    expect(r.map((d) => d.dayOfWeek)).toEqual(["mon", "wed", "fri"]);
    expect(r.map((d) => d.dateIso)).toEqual(["2026-06-22", "2026-06-24", "2026-06-26"]);
  });

  it("is deterministic across repeated calls with the same input", () => {
    const r = subscriptionDeliveryDates({ startDate: "2026-06-22", durationWeeks: 1, deliveryDays: ["mon", "wed", "fri"] });
    expect(r.map((d) => d.dateIso)).toEqual(["2026-06-22", "2026-06-24", "2026-06-26"]);
  });
});

describe("thisWeekStartIso", () => {
  it("returns this week's Monday relative to 'now' in the zone", () => {
    const now = Date.UTC(2026, 5, 24, 16); // ~noon Toronto
    expect(thisWeekStartIso(now, "America/Toronto")).toBe("2026-06-22");
  });
});

describe("comingWeekStartIso", () => {
  it("returns next week's Monday relative to 'now' in the zone", () => {
    // Current week Mon = 06-22, coming = 06-29.
    const now = Date.UTC(2026, 5, 24, 16); // ~noon Toronto
    expect(comingWeekStartIso(now, "America/Toronto")).toBe("2026-06-29");
  });
});

describe("subscriptionTrips", () => {
  const eat = [...WEEKDAYS];
  const span = (r: ReturnType<typeof subscriptionTrips>) => r && { first: r.trips[0]!.dateIso, last: r.trips.at(-1)!.dateIso, shifted: r.shifted };
  it("Tuesday start on a Mon–Fri plan moves the missed Monday after the last week", () => {
    const r = subscriptionTrips({ startDate: "2026-10-06", durationWeeks: 2, deliveryDays: [...WEEKDAYS], eatingDays: eat });
    expect(span(r)).toEqual({ first: "2026-10-06", last: "2026-10-19", shifted: true });
    expect(tripsByWeek(r!.trips).map((w) => [w.weekStart, w.trips.map((t) => t.day)])).toEqual([
      ["2026-10-05", ["tue", "wed", "thu", "fri"]],
      ["2026-10-12", ["mon", "tue", "wed", "thu", "fri"]],
      ["2026-10-19", ["mon"]],
    ]);
  });
  it("Monday start fills whole weeks", () => {
    expect(span(subscriptionTrips({ startDate: "2026-10-05", durationWeeks: 2, deliveryDays: [...WEEKDAYS], eatingDays: eat })))
      .toEqual({ first: "2026-10-05", last: "2026-10-16", shifted: false });
  });
  it("MWF trips: Tuesday start first delivers Wednesday, Monday trip lands at the end carrying Mon+Tue", () => {
    const r = subscriptionTrips({ startDate: "2026-10-06", durationWeeks: 1, deliveryDays: ["mon", "wed", "fri"], eatingDays: eat });
    expect(span(r)).toEqual({ first: "2026-10-07", last: "2026-10-12", shifted: true });
    expect(r!.trips.at(-1)).toEqual({ dateIso: "2026-10-12", day: "mon", units: 2, days: ["mon", "tue"] });
  });
});

describe("a weekly Sunday option", () => {
  const input = { startDate: "2026-12-06", durationWeeks: 2, deliveryDays: ["sun"] as const, eatingDays: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const };
  it("walks Sunday drop dates, one per week, none shifted", () => {
    const r = subscriptionTrips({ ...input, deliveryDays: [...input.deliveryDays], eatingDays: [...input.eatingDays], planType: "healthy" });
    expect(r!.trips.map((t) => [t.dateIso, t.units])).toEqual([["2026-12-06", 7], ["2026-12-13", 7]]);
    expect(r!.shifted).toBe(false);
  });
  it("groups drops into Monday-start weeks for both templates", () => {
    const r = subscriptionTrips({ ...input, deliveryDays: [...input.deliveryDays], eatingDays: [...input.eatingDays] })!;
    expect(tripsByWeek(r.trips, "healthy").map((w) => w.weekStart)).toEqual(["2026-11-30", "2026-12-07"]);
    expect(tripsByWeek(r.trips).map((w) => w.weekStart)).toEqual(["2026-11-30", "2026-12-07"]);
  });
  it("week starts take the plan type", () => {
    const wed = Date.UTC(2026, 11, 2, 15);
    expect(thisWeekStartIso(wed, "UTC")).toBe("2026-11-30");
    expect(thisWeekStartIso(wed, "UTC", "healthy")).toBe("2026-11-30");
    expect(comingWeekStartIso(wed, "UTC", "healthy")).toBe("2026-12-07");
  });

  it("a weekly Sunday drop reads from its Sunday, never the Monday before the plan starts", () => {
    const r = subscriptionTrips({ startDate: "2027-01-03", durationWeeks: 2, deliveryDays: ["sun"], eatingDays: ["mon", "tue", "wed", "thu", "fri"] })!;
    expect(previewWeeks(r.trips).map((w) => [w.weekStart, w.trips.map((t) => t.units)])).toEqual([["2027-01-03", [5]], ["2027-01-10", [5]]]);
  });
});

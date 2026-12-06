import { describe, expect, it } from "vitest";
import { evenSplit, fitSplit, isQuantityOrder, moveMeal, trialMode, plannedMealDeliveries, splitError, splitLabel, unitCount, unitsByWeekday } from "../ordering";

describe("evenSplit", () => {
  it("gives the extra meal to the first delivery of the menu week, stored Monday-first", () => {
    expect(evenSplit(7, ["sun", "wed"], "sun")).toEqual([3, 4]);
    expect(evenSplit(7, ["sun", "wed"], "mon")).toEqual([4, 3]);
    expect(evenSplit(14, ["sun"], "sun")).toEqual([14]);
  });
});

describe("unitsByWeekday", () => {
  it("maps a Monday-first split onto the delivery weekdays", () => {
    expect(unitsByWeekday([3, 4], ["sun", "wed"])).toEqual({ wed: 3, sun: 4 });
  });
});

describe("splitError", () => {
  const rules = { deliveryDays: 2, min: 2, max: 14, trial: false };
  it("accepts a split inside the limits, and a single-delivery trial", () => {
    expect(splitError([3, 4], rules)).toBeNull();
    expect(splitError([4], { ...rules, min: 1, max: 5, trial: true })).toBeNull();
  });
  it.each([
    [[1.5, 2], rules, "Meals must be whole numbers"],
    [[2, 2], { ...rules, trial: true }, "A trial is a single delivery"],
    [[4], rules, "Choose meals for each delivery day"],
    [[0, 4], rules, "Each delivery needs at least 1 meal"],
    [[1], { ...rules, deliveryDays: 1 }, "Pick 2 to 14 meals a week"],
    [[8, 7], rules, "Pick 2 to 14 meals a week"],
  ])("rejects %j", (split, r, message) => {
    expect(splitError(split, r)).toBe(message);
  });
});

describe("isQuantityOrder", () => {
  it("reads the order's ordering", () => {
    expect(isQuantityOrder({ ordering: "quantity" })).toBe(true);
    expect(isQuantityOrder({ ordering: "days" })).toBe(false);
  });
});

describe("meal and tiffin counts", () => {
  it("names the unit, singular for one", () => {
    expect(unitCount(1, "meal")).toBe("1 meal");
    expect(unitCount(7, "meal")).toBe("7 meals");
    expect(unitCount(2, "tiffin")).toBe("2 tiffins");
  });
  it("labels a split by delivery weekday, Monday first", () => {
    expect(splitLabel([3, 4], ["sun", "wed"])).toBe("Wed 3 · Sun 4");
    expect(splitLabel([7], ["sun"])).toBe("Sun 7");
  });
});

describe("plannedMealDeliveries", () => {
  it("Sun+Wed, [4,3] Monday-first, 2 weeks from a Sunday", () => {
    expect(plannedMealDeliveries({ startDate: "2026-12-13", durationWeeks: 2, unitsPerDelivery: [4, 3], trial: false }, ["wed", "sun"]))
      .toEqual([{ date: "2026-12-13", units: 3 }, { date: "2026-12-16", units: 4 }, { date: "2026-12-20", units: 3 }, { date: "2026-12-23", units: 4 }]);
  });
  it("a trial is the first date only", () => {
    expect(plannedMealDeliveries({ startDate: "2026-12-13", durationWeeks: 1, unitsPerDelivery: [5], trial: true }, ["sun"])).toEqual([{ date: "2026-12-13", units: 5 }]);
  });
});

describe("helpers moved from the order draft", () => {
  it("fitSplit refits an invalid split from its total", () => {
    expect(fitSplit([5], ["wed", "sun"], { limits: { min: 2, max: 14 }, weekStartDay: "sun" })).toEqual([2, 3]);
  });

  it("moveMeal moves one meal", () => {
    expect(moveMeal([3, 4], 1, 0)).toEqual([4, 3]);
  });

  it("trialMode counts meals for a quantity plan", () => {
    expect(trialMode(true, 6, 2)).toEqual({ multiDay: false, mealMin: 2, mealMax: 6 });
  });
});

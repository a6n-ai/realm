import { describe, expect, it } from "vitest";
import { liveFrequencies } from "../live-frequencies";

const freq = (key: string, foodCategory: string, weekdays: string[] | null) => ({ publicId: key, key, name: key, daysPerWeek: weekdays?.length ?? 0, weekdays, foodCategory });

describe("liveFrequencies", () => {
  const plans = [{ foodCategory: "indian" }];

  it("keeps only the delivery schedules of plans that are on sale", () => {
    const all = [freq("5_day", "indian", ["mon", "tue", "wed", "thu", "fri"]), freq("mwf", "indian", ["mon", "wed", "fri"]), freq("weekly_sun", "healthy", ["sun"])];
    expect(liveFrequencies(all, plans).map((f) => f.key)).toEqual(["5_day", "mwf"]);
  });

  it("brings a schedule back once its plan is on sale", () => {
    const all = [freq("5_day", "indian", ["mon", "tue", "wed", "thu", "fri"]), freq("weekly_sun", "healthy", ["sun"])];
    expect(liveFrequencies(all, [{ foodCategory: "indian" }, { foodCategory: "healthy" }]).map((f) => f.key)).toEqual(["5_day", "weekly_sun"]);
  });

  it("drops a schedule with no fixed weekdays", () => {
    expect(liveFrequencies([freq("custom", "indian", null)], plans)).toEqual([]);
  });
});

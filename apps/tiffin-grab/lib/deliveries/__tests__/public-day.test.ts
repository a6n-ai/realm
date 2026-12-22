import { describe, expect, it } from "vitest";
import type { CalendarDay, ResolvedMeal } from "../customer-deliveries.service.d1";
import { publicDay } from "../view/public-day";

const meal = [{ category: "sabzi", selectable: true, label: "Sabzi", quantity: 1, picks: [{ dishId: "41", dishPublicId: "dsh_1", name: "Aloo", isDefaulted: true }] }] as ResolvedMeal;
const day = { date: "2026-12-07", meal, carriedMeals: { "2026-12-08": meal }, options: [] } as unknown as CalendarDay;

describe("publicDay", () => {
  it("drops the internal dish id from the day's meal and every carried day's", () => {
    const sent = publicDay(day);
    expect(JSON.parse(JSON.stringify(sent))).toEqual(sent);
    expect(sent.meal![0]!.picks).toEqual([{ dishPublicId: "dsh_1", name: "Aloo", isDefaulted: true }]);
    expect(sent.carriedMeals!["2026-12-08"]![0]!.picks).toEqual(sent.meal![0]!.picks);
  });

  it("leaves a day with no released meal as it is", () => {
    expect(publicDay({ ...day, meal: null, carriedMeals: undefined })).toEqual({ ...day, meal: null, carriedMeals: undefined });
  });
});

import { describe, expect, it } from "vitest";
import { splitMeals, type MealCount } from "../split-meals";

const autos = (r: MealCount<string>[]) => r.map((m) => m.auto);

describe("splitMeals", () => {
  it("spreads 7 meals over 5 dishes", () => expect(autos(splitMeals(7, ["a", "b", "c", "d", "e"], new Map()))).toEqual([2, 2, 1, 1, 1]));

  it("keeps chosen meals and spreads only the missing ones", () => {
    expect(splitMeals(7, ["a", "b"], new Map([["a", 4]]))).toEqual([{ dishId: "a", chosen: 4, auto: 2 }, { dishId: "b", chosen: 0, auto: 1 }]);
  });

  it("drops a choice for a dish that is not listed", () => expect(splitMeals(2, ["a"], new Map([["z", 2]]))).toEqual([{ dishId: "a", chosen: 0, auto: 2 }]));

  it("returns an over-full delivery as chosen", () => expect(splitMeals(1, ["a"], new Map([["a", 3]]))).toEqual([{ dishId: "a", chosen: 3, auto: 0 }]));

  it("returns nothing when there is no dish", () => expect(splitMeals(5, [], new Map())).toEqual([]));
});

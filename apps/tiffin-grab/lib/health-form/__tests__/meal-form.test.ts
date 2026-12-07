import { describe, expect, it } from "vitest";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { categoryRules } from "@/lib/catalog/category-rules";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import {
  dishDeliveries, formKind, healthSteps, healthTrial, mealCheckoutFacts, mealOptions, mealStepReason, prunePicks, setDishPick,
  type ReleasedMealWeek,
} from "../meal-form";

const catalog = {
  foodCategories: [{ key: "healthy", template: "healthy", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
  plans: [{ publicId: "pln_fx", key: "fx", name: "Fx", description: "", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"], allowedStartDays: [] }],
  mealSizes: [{ publicId: "msz_fx", key: "fx", name: "Fx Regular", planKey: "fx", items: [{ planKey: "fx" }], trial: false, servesWeekends: true }],
  frequencies: [
    { publicId: "f1", key: "sun_wed", name: "Sun and Wed", daysPerWeek: 2, weekdays: ["sun", "wed"], foodCategory: "healthy" },
    { publicId: "f2", key: "sun", name: "Sunday", daysPerWeek: 1, weekdays: ["sun"], foodCategory: "healthy" },
    { publicId: "f3", key: "three", name: "Three", daysPerWeek: 3, weekdays: ["sun", "tue", "thu"], foodCategory: "healthy" },
  ],
  durations: [{ weeks: 1 }, { weeks: 4 }],
} as unknown as ClientCatalogSnapshot;
const rules = categoryRules(catalog, "healthy");
const sel = (over: Partial<WizardSelections> = {}): WizardSelections => ({
  ...initialSelections, planKey: "fx", mealSizeId: "msz_fx", frequencyKey: "sun_wed", eatingDays: [], durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4], ...over,
});
const opts = { rules, trial: null, isTrial: false, mealsPerWeek: 7, planned: [] as { date: string; units: number }[] };

describe("formKind", () => {
  it("picks the Health form for a quantity template only", () => {
    expect(formKind("healthy")).toBe("health");
    expect(formKind("tiffin")).toBe("wizard");
    expect(formKind(null)).toBe("wizard");
    expect(formKind(undefined)).toBe("wizard");
  });
});

describe("healthTrial", () => {
  it("reads meal bounds from the trial settings", () => {
    expect(healthTrial({ frequencyKey: "t", weekdays: ["sun"], maxDays: 6, minUnits: 2 })).toEqual({ minMeals: 2, maxMeals: 6, weekdays: ["sun"] });
    expect(healthTrial({ frequencyKey: "t", weekdays: ["sun"], maxDays: null, minUnits: null })).toBeNull();
    expect(healthTrial({ frequencyKey: "t", weekdays: [], maxDays: 6, minUnits: null })).toBeNull();
  });
});

describe("mealOptions and healthSteps", () => {
  it("offers options of one or two delivery days", () => {
    expect(mealOptions(catalog, sel()).map((f) => f.key)).toEqual(["sun_wed", "sun"]);
  });

  it("adds the dishes step only when dishes are offered", () => {
    expect(healthSteps({ trial: false, dishes: false })).toEqual(["meals", "delivery"]);
    expect(healthSteps({ trial: true, dishes: true })).toEqual(["meals", "delivery", "dishes"]);
  });
});

describe("mealStepReason", () => {
  it("meals", () => {
    expect(mealStepReason("meals", catalog, sel({ mealSizeId: "" }), opts)).toBe("Pick a meal size.");
    expect(mealStepReason("meals", catalog, sel(), { ...opts, mealsPerWeek: 1 })).toBe("Pick 2 to 14 meals a week.");
    expect(mealStepReason("meals", catalog, sel({ durationWeeks: 3 }), opts)).toBe("Choose how many weeks.");
    expect(mealStepReason("meals", catalog, sel(), opts)).toBeNull();
  });

  it("a trial needs a meal count inside the bounds", () => {
    const trial = { minMeals: 2, maxMeals: 6, weekdays: ["sun" as const] };
    const o = { ...opts, trial, isTrial: true };
    expect(mealStepReason("meals", catalog, sel({ trialDays: 9 }), o)).toBe("Pick 2 to 6 trial meals.");
    expect(mealStepReason("meals", catalog, sel({ trialDays: 4 }), o)).toBeNull();
  });

  it("delivery", () => {
    expect(mealStepReason("delivery", catalog, sel({ frequencyKey: "" }), opts)).toBe("Choose a delivery day.");
    expect(mealStepReason("delivery", catalog, sel({ unitsPerDelivery: [1, 0] }), opts)).toBe("Each delivery needs at least 1 meal.");
    expect(mealStepReason("delivery", catalog, sel({ startDate: "" }), opts)).toBe("Choose your first delivery.");
    expect(mealStepReason("delivery", catalog, sel(), opts)).toBeNull();
  });

  it("dishes", () => {
    const planned = [{ date: "2026-12-13", units: 4 }];
    expect(mealStepReason("dishes", catalog, sel({ dishPicks: [{ delivery: 0, dishId: "d1", quantity: 5 }] }), { ...opts, planned })).toBe("Too many meals chosen for Sun, Dec 13.");
    expect(mealStepReason("dishes", catalog, sel({ dishPicks: [{ delivery: 0, dishId: "d1", quantity: 4 }] }), { ...opts, planned })).toBeNull();
  });
});

describe("dish picks", () => {
  const week: ReleasedMealWeek = {
    weekStart: "2026-12-13",
    dishes: [
      { publicId: "d1", name: "Dish one", planKey: "fx" },
      { publicId: "d2", name: "Dish two", planKey: "fx" },
      { publicId: "d3", name: "Other", planKey: "other" },
    ],
  };
  const planned = [{ date: "2026-12-13", units: 4 }, { date: "2026-12-16", units: 3 }, { date: "2026-12-20", units: 4 }];
  const offered = dishDeliveries(planned, [week], { items: [{ planKey: "fx" }] }, "healthy");

  it("dishDeliveries lists released deliveries with the dishes of the size", () => {
    expect(offered.map((o) => o.delivery)).toEqual([0, 1]);
    expect(offered.every((o) => o.dishes.map((d) => d.publicId).join() === "d1,d2")).toBe(true);
  });

  it("setDishPick replaces and drops zeros", () => {
    const one = setDishPick([], 0, "d1", 2);
    expect(one).toEqual([{ delivery: 0, dishId: "d1", quantity: 2 }]);
    expect(setDishPick(one, 0, "d1", 3)).toEqual([{ delivery: 0, dishId: "d1", quantity: 3 }]);
    expect(setDishPick(one, 0, "d1", 0)).toEqual([]);
  });

  it("prunePicks caps a delivery, and drops moved or unoffered picks", () => {
    const picks = [{ delivery: 0, dishId: "d1", quantity: 3 }, { delivery: 0, dishId: "d2", quantity: 2 }];
    expect(prunePicks(picks, offered, ["2026-12-13"])).toEqual([{ delivery: 0, dishId: "d1", quantity: 3 }, { delivery: 0, dishId: "d2", quantity: 1 }]);
    expect(prunePicks(picks, offered, ["2026-12-06"])).toEqual([]);
    expect(prunePicks([{ delivery: 0, dishId: "d9", quantity: 1 }], offered, ["2026-12-13"])).toEqual([]);
    expect(prunePicks([{ delivery: 2, dishId: "d1", quantity: 1 }], offered, ["2026-12-13", "2026-12-16", "2026-12-20"])).toEqual([]);
  });
});

describe("mealCheckoutFacts", () => {
  it("states the plan in meals", () => {
    const facts = mealCheckoutFacts(catalog, sel({ dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }] }), { d1: "Dish one" })!;
    expect(facts.perWeek).toBe("7 meals a week");
    expect(facts.split).toBe("Wed 3 · Sun 4");
    expect(facts.total(28)).toBe("28 meals");
    expect(facts.dishes).toEqual([{ date: "Sun, Dec 13", lines: ["Dish one × 2"] }]);
    expect(facts.firstArrives).toBe("Your first meals arrive");
    expect(JSON.stringify({ ...facts, total: facts.total(1) })).not.toMatch(/bowl|tiffin/i);
  });

  it("names an unknown dish, and states a trial", () => {
    const facts = mealCheckoutFacts(catalog, sel({ dishPicks: [{ delivery: 0, dishId: "gone", quantity: 1 }] }), {})!;
    expect(facts.dishes[0]!.lines).toEqual(["Chosen dish × 1"]);
    const trial = mealCheckoutFacts({ ...catalog, mealSizes: [{ ...catalog.mealSizes[0]!, trial: true }] } as ClientCatalogSnapshot, sel({ frequencyKey: "sun", unitsPerDelivery: undefined, trialDays: 5 }), {})!;
    expect(trial.perWeek).toBe("5 trial meals");
    expect(trial.split).toBeNull();
  });

  it("is null for a days plan", () => {
    const days = { ...catalog, foodCategories: [], plans: [{ ...catalog.plans[0]!, foodCategory: "tiffin" }] } as unknown as ClientCatalogSnapshot;
    expect(mealCheckoutFacts(days, sel(), {})).toBeNull();
  });
});

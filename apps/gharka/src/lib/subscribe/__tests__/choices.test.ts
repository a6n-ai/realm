import { describe, expect, test } from "vitest";
import { DEFAULT_PICK_RULE } from "../../orders/meal-pick";
import type { OrderPeriod } from "../../order-periods/period";
import { DEFAULT_RULES, type WeekdayCode } from "../../rules";
import { changedPicks, daysOf, missingStep, type Offer, parseChoices, rulesFor, sizeFor, sizeForPlan, withDefaults } from "../choices";

const ALL = "breakfast,mid_morning,lunch,evening_snack,dinner";
const times = ALL.split(",").map((key) => ({ key, label: key, icon: null, main: key === "lunch" || key === "dinner" }));

const MON_FRI: WeekdayCode[] = ["mon", "tue", "wed", "thu", "fri"];
const MON_SAT: WeekdayCode[] = [...MON_FRI, "sat"];
const period = (id: string, over: Partial<OrderPeriod> = {}): OrderPeriod => ({
  id, label: id, days: 1, unit: "weeks", daySets: [MON_FRI, MON_SAT, [...MON_SAT, "sun"]], maxCount: 4, sortOrder: 0, active: true,
  maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null, ...over,
});

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec.
const offer: Offer = {
  sizes: [
    {
      id: "msz_full", planKey: "balanced", planName: "Balanced", tier: "medium", sizeName: "Medium", scale: 100, meals: "full", name: "Balanced Medium", description: null, priceAed: 90, times, rule: DEFAULT_PICK_RULE,
      prices: { [ALL]: 90, "lunch,dinner": 45 },
      kcal: { [ALL]: [2100, 2100], "lunch,dinner": [900, 1000] },
    },
  ],
  plans: [],
  periods: [
    period("dur_trial", { days: 3, unit: "days", daySets: [MON_SAT], maxCount: 1 }),
    period("dur_week", { sortOrder: 1 }),
    period("dur_office", { sortOrder: 2, daySets: [MON_FRI] }),
    period("dur_month", { days: 4, maxCount: 6, sortOrder: 3 }),
  ],
  rules: DEFAULT_RULES,
  now: Date.parse("2026-12-08T06:00:00Z"),
};
const ok = { plan: "balanced", portion: "medium", meals: ALL, period: "dur_week", set: "mon,tue,wed,thu,fri", count: 1, start: "2026-12-09" } as const;

describe("subscribe choices", () => {
  test("malformed values are dropped", () =>
    expect(parseChoices({ plan: "balanced", portion: "Not A Key", n: "x", set: "Mon;fri", start: "9/12" })).toEqual({ plan: "balanced" }));

  test("the URL's n is the count", () => expect(parseChoices({ n: "2" }).count).toBe(2));

  test("invalid calendar dates, non-positive counts and empty strings are dropped", () => {
    expect(parseChoices({ plan: " ", period: "", meals: "Lunch;dinner", n: "0", start: "2026-02-30" })).toEqual({});
    expect(parseChoices({ n: "-6" })).toEqual({});
    expect(parseChoices({ n: "2.5" })).toEqual({});
    expect(parseChoices({ period: "dur_week", set: "mon,fri", meals: "lunch,dinner", start: "2026-12-09" })).toEqual({
      period: "dur_week",
      set: "mon,fri",
      meals: "lunch,dinner",
      start: "2026-12-09",
    });
  });

  // The router parses what it has already parsed, on every navigation.
  test("parsing its own output changes nothing", () => {
    for (const raw of [{ period: "dur_week", set: "mon,tue,wed,thu,fri", n: 2 }, { freq: "frq_x", days: 26 }]) {
      const once = parseChoices(raw);
      expect(parseChoices(once)).toEqual(once);
    }
  });

  test("sizeFor prices the pick on the portion's size, and nothing for a pick that is not sold", () => {
    expect(sizeFor(offer.sizes, { plan: "balanced", portion: "medium", meals: "lunch,dinner" })).toMatchObject({ id: "msz_full", priceAed: 45, kcalMin: 900, kcalMax: 1000 });
    expect(sizeFor(offer.sizes, { plan: "balanced", portion: "medium", meals: "lunch" })).toBeUndefined();
    expect(sizeFor(offer.sizes, { plan: "balanced", portion: "large", meals: ALL })).toBeUndefined();
    expect(sizeFor(offer.sizes, { plan: "balanced", portion: "medium" })).toBeUndefined();
  });

  test("a valid pick is kept in day order, anything else becomes all the size's times", () => {
    expect(withDefaults({ meals: "dinner,lunch" }, offer).meals).toBe("lunch,dinner");
    for (const meals of ["lunch,brunch", "lunch,dinner,brunch", "lunch", "lunch,lunch", undefined]) expect(withDefaults({ meals }, offer).meals).toBe(ALL);
  });

  test("the size's own rule decides what a valid pick is", () => {
    const bySize = (minMeals: number) => ({ ...offer, sizes: [{ ...offer.sizes[0], rule: { minMeals, minMain: 1 } }] });
    expect(withDefaults({ meals: "lunch" }, bySize(1)).meals).toBe("lunch");
    expect(withDefaults({ meals: "lunch,dinner" }, bySize(3)).meals).toBe(ALL);
  });

  test("the day count comes from the period, the set and the count", () => {
    expect(daysOf(ok, offer)).toBe(5);
    expect(daysOf({ ...ok, period: "dur_month", set: "mon,tue,wed,thu,fri,sat", count: 2 }, offer)).toBe(48);
    expect(daysOf({ ...ok, count: 5 }, offer)).toBeUndefined();
  });

  test("each missing or stale choice names its step", () => {
    expect(missingStep(ok, offer)).toBeNull();
    expect(missingStep({}, offer)).toBe(1);
    expect(missingStep({ ...ok, portion: "large" }, offer)).toBe(2);
    expect(missingStep({ ...ok, start: "2026-12-08" }, offer)).toBe(3); // cutoff passed
    expect(missingStep({ ...ok, period: "dur_gone" }, offer)).toBe(3);
  });

  test("a set the period does not offer is step 3", () => {
    expect(missingStep({ ...ok, set: "mon,wed" }, offer)).toBe(3);
    expect(missingStep({ ...ok, period: "dur_office", set: "mon,tue,wed,thu,fri,sat" }, offer)).toBe(3);
    expect(missingStep({ ...ok, set: undefined }, offer)).toBe(3);
  });

  test("a count above max is step 3", () => {
    expect(missingStep({ ...ok, count: 4 }, offer)).toBeNull();
    expect(missingStep({ ...ok, count: 5 }, offer)).toBe(3);
  });

  test("two periods of equal length keep their own picks", () => {
    const office = withDefaults({ period: "dur_office", set: "mon,tue,wed,thu,fri", count: 3 }, offer);
    expect(office).toMatchObject({ period: "dur_office", set: "mon,tue,wed,thu,fri", count: 3 });
    expect(changedPicks({ ...ok, period: "dur_office" }, offer)).toBe(false);
    expect(withDefaults({ period: "dur_week", set: "mon,tue,wed,thu,fri,sat" }, offer)).toMatchObject({ period: "dur_week", set: "mon,tue,wed,thu,fri,sat" });
  });

  test("start must be a delivery day of the chosen set", () => {
    expect(rulesFor(offer, ok.set).deliveryDays).toEqual([1, 2, 3, 4, 5]);
    expect(missingStep({ ...ok, start: "2026-12-12" }, offer)).toBe(3); // Saturday is off on Mon-Fri
    expect(missingStep({ ...ok, set: "mon,tue,wed,thu,fri,sat", start: "2026-12-12" }, offer)).toBeNull();
    expect(missingStep({ ...ok, set: "mon,tue,wed,thu,fri,sat,sun", start: "2026-12-13" }, offer)).toBeNull();
    expect(withDefaults({ ...ok, start: "2026-12-12" }, offer).start).toBe("2026-12-09");
  });

  test("an old link with freq or days falls back to the first period and is reported changed", () => {
    for (const raw of [{ freq: "frq_5" }, { days: "26" }, { freq: "frq_5", days: "26" }]) {
      const search = parseChoices({ plan: "balanced", ...raw });
      expect(withDefaults(search, offer)).toMatchObject({ period: "dur_trial", set: "mon,tue,wed,thu,fri,sat", count: 1 });
      expect(changedPicks(search, offer)).toBe(true);
    }
    expect(withDefaults(parseChoices({ days: 26 }), offer)).not.toHaveProperty("legacy");
  });

  test("defaults keep valid picks", () =>
    expect(withDefaults({ meals: "lunch,dinner", period: "dur_month", count: 2 }, offer)).toMatchObject({
      plan: "balanced",
      portion: "medium",
      meals: "lunch,dinner",
      period: "dur_month",
      set: "mon,tue,wed,thu,fri",
      count: 2,
      start: "2026-12-09",
    }));

  test("a combination no longer sold falls back to one that is", () =>
    expect(withDefaults({ plan: "balanced", portion: "large" }, offer)).toMatchObject({ portion: "medium" }));

  test("defaults replace a stale start", () => expect(withDefaults({ start: "2026-12-08" }, offer).start).toBe("2026-12-09"));

  test("with no period on sale there is no period pick", () => {
    const none = withDefaults({ period: "dur_week" }, { ...offer, periods: [] });
    expect(none).not.toHaveProperty("period");
    expect(daysOf(none, { ...offer, periods: [] })).toBeUndefined();
    expect(missingStep(none, { ...offer, periods: [] })).toBe(3);
  });

  test("an empty catalogue offers nothing", () => expect(missingStep({}, { ...offer, sizes: [] })).toBe(1));
});

describe("portion keys", () => {
  const sized = (tier: string, sizeName: string, scale: number) => ({ ...offer.sizes[0], id: `msz_${tier}`, tier, sizeName, scale });

  test("a plan with no Medium defaults to the size closest to 1.00", () => {
    const noMedium = { ...offer, sizes: [sized("small", "Small", 85), sized("large", "Large", 115)] };
    expect(withDefaults({ plan: "balanced" }, noMedium).portion).toBe("small");
  });

  test("an old link with a size that is gone falls back to the default", () => {
    const search = { plan: "balanced", portion: "jumbo" };
    expect(withDefaults(search, offer).portion).toBe("medium");
    expect(changedPicks(search, offer)).toBe(true);
  });

  // The router reads ?portion=500 as a number.
  test("a key of digits only is read from the URL", () => expect(parseChoices({ portion: 500 }).portion).toBe("500"));
});

describe("sizeForPlan", () => {
  const other = { ...offer.sizes[0], id: "msz_veg", planKey: "vegetarian", planName: "Vegetarian", prices: { [ALL]: 77, "lunch,dinner": 39 }, kcal: { [ALL]: [1900, 1900] as [number, number], "lunch,dinner": [800, 900] as [number, number] } };
  const two = [...offer.sizes, other];

  test("a plan card prices the customer's portion and meals, so it follows what they picked", () => {
    expect(sizeForPlan(two, {}, "balanced")).toMatchObject({ priceAed: 90, kcalMin: 2100 });
    expect(sizeForPlan(two, { portion: "medium", meals: "lunch,dinner" }, "balanced")).toMatchObject({ priceAed: 45, kcalMin: 900, kcalMax: 1000 });
    expect(sizeForPlan(two, { plan: "balanced", portion: "medium", meals: "lunch,dinner" }, "vegetarian")).toMatchObject({ priceAed: 39 });
  });

  test("meals a plan does not sell fall back to every meal on it", () => {
    expect(sizeForPlan(two, { meals: "lunch" }, "vegetarian")).toMatchObject({ priceAed: 77 });
  });
});

describe("changedPicks", () => {
  const same = { plan: "balanced", portion: "medium", meals: "lunch,dinner", period: "dur_week", set: "mon,tue,wed,thu,fri", count: 2 } as const;

  test("nothing changed: picks on sale, in any meal order, or not given at all", () => {
    expect(changedPicks({}, offer)).toBe(false);
    expect(changedPicks(same, offer)).toBe(false);
    expect(changedPicks({ ...same, meals: "dinner,lunch" }, offer)).toBe(false);
  });

  test("a given plan, portion, meals, period, set or count that is no longer on sale", () => {
    for (const patch of [{ plan: "keto" }, { portion: "large" }, { meals: "lunch" }, { period: "dur_gone" }, { set: "mon" }, { count: 9 }] as const)
      expect(changedPicks({ ...same, ...patch }, offer)).toBe(true);
  });

  test("the start date is ignored", () => expect(changedPicks({ ...same, start: "2020-01-01" }, offer)).toBe(false));
});

describe("custom period", () => {
  const custom = period("dur_custom", { unit: "custom", days: 6, maxCount: 1, sortOrder: 4 });
  const withCustom: Offer = { ...offer, periods: [...offer.periods, custom] };
  const range = { ...ok, period: "dur_custom", start: "2026-12-14", end: "2026-12-21" };

  test("a link keeps the first and last day", () => {
    const c = withDefaults(parseChoices(range), withCustom);
    expect(c).toEqual(range);
    expect(daysOf(c, withCustom)).toBe(6);
    expect(missingStep(c, withCustom)).toBeNull();
    expect(changedPicks(parseChoices(range), withCustom)).toBe(false);
  });

  test("no day is picked for the customer", () => {
    const c = withDefaults({ ...ok, period: "dur_custom", start: undefined }, withCustom);
    expect(c.start).toBeUndefined();
    expect(c.end).toBeUndefined();
    expect(missingStep(c, withCustom)).toBe(3);
  });

  test("an end before the start is dropped, and too few days stays on the date step", () => {
    expect(withDefaults({ ...range, end: "2026-12-11" }, withCustom).end).toBeUndefined();
    expect(missingStep({ ...range, end: "2026-12-18" }, withCustom)).toBe(3);
  });

  test("a last day that cannot be priced is dropped: too few days, too many, or fewer after a change of days", () => {
    expect(withDefaults({ ...range, end: "2026-12-18" }, withCustom).end).toBeUndefined();
    expect(withDefaults({ ...range, end: "2028-06-30" }, withCustom).end).toBeUndefined();
    // Mon 14 to Sat 19 is 6 days on Mon-Sat, 5 on Mon-Fri.
    const six = { ...range, set: "mon,tue,wed,thu,fri,sat", end: "2026-12-19" };
    expect(withDefaults(six, withCustom).end).toBe("2026-12-19");
    expect(withDefaults({ ...six, set: "mon,tue,wed,thu,fri" }, withCustom).end).toBeUndefined();
    expect(changedPicks({ ...range, end: "2026-12-18" }, withCustom)).toBe(true);
  });

  test("a start that has passed falls back to the first period", () => {
    const old = { ...range, start: "2026-12-01", end: "2026-12-20" };
    const c = withDefaults(old, withCustom);
    expect(c.period).toBe("dur_trial");
    expect(c.end).toBeUndefined();
    expect(c.start).toBe("2026-12-09");
    expect(changedPicks(old, withCustom)).toBe(true);
  });

  test("another period has no last day", () => {
    expect(withDefaults({ ...ok, end: "2026-12-30" }, withCustom).end).toBeUndefined();
  });
});

test("a change of days moves a custom first day on, and does not start the plan over", () => {
  const custom = period("dur_custom", { unit: "custom", days: 6, maxCount: 1, sortOrder: 4 });
  // Sat 12 Dec is open every day of the week, but Mon-Fri starts it on Mon 14.
  const c = withDefaults({ ...ok, period: "dur_custom", set: "mon,tue,wed,thu,fri", start: "2026-12-12", end: "2026-12-25" }, { ...offer, periods: [...offer.periods, custom], now: Date.parse("2026-12-11T06:00:00Z") });
  expect(c).toMatchObject({ period: "dur_custom", start: "2026-12-14", end: "2026-12-25" });
});

test("passed dates are dropped even when Custom is the first period", () => {
  const custom = period("dur_custom", { unit: "custom", days: 6, maxCount: 1, sortOrder: -1 });
  const first: Offer = { ...offer, periods: [...offer.periods, custom] };
  const old = { ...ok, period: "dur_custom", start: "2026-12-01", end: "2026-12-20" };
  const c = withDefaults(old, first);
  expect(c.period).toBe("dur_custom");
  expect(c.start).toBeUndefined();
  expect(c.end).toBeUndefined();
  expect(changedPicks(old, first)).toBe(true);
});

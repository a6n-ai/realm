import { describe, expect, test } from "vitest";
import { DEFAULT_RULES } from "../../rules";
import { changedPicks, missingStep, type Offer, parseChoices, rulesFor, sizeFor, withDefaults } from "../choices";

const ALL = "breakfast,mid_morning,lunch,evening_snack,dinner";
const times = ALL.split(",").map((key) => ({ key, label: key, icon: null, main: key === "lunch" || key === "dinner" }));

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec.
const offer: Offer = {
  sizes: [
    {
      id: "msz_full", planKey: "balanced", planName: "Balanced", tier: "medium", sizeName: "Medium", scale: 100, meals: "full", name: "Balanced Medium", description: null, priceAed: 90, times,
      prices: { [ALL]: 90, "lunch,dinner": 45 },
      kcal: { [ALL]: [2100, 2100], "lunch,dinner": [900, 1000] },
    },
  ],
  plans: [],
  frequencies: [],
  durations: [3, 6, 26, 52],
  durationLabels: {},
  rules: DEFAULT_RULES,
  now: Date.parse("2026-12-08T06:00:00Z"),
};

describe("subscribe choices", () => {
  test("malformed values are dropped", () =>
    expect(parseChoices({ plan: "balanced", portion: "Not A Key", days: "x", start: "9/12" })).toEqual({ plan: "balanced" }));

  test("the URL string form of days is read", () => expect(parseChoices({ days: "26" }).days).toBe(26));

  test("invalid calendar dates, non-positive days and empty strings are dropped", () => {
    expect(parseChoices({ plan: " ", freq: "", meals: "Lunch;dinner", days: "0", start: "2026-02-30" })).toEqual({});
    expect(parseChoices({ days: "-6" })).toEqual({});
    expect(parseChoices({ days: "26.5" })).toEqual({});
    expect(parseChoices({ freq: "mon-fri", meals: "lunch,dinner", start: "2026-12-09" })).toEqual({
      freq: "mon-fri",
      meals: "lunch,dinner",
      start: "2026-12-09",
    });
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

  test("each missing or stale choice names its step", () => {
    const ok = { plan: "balanced", portion: "medium", meals: ALL, days: 6, start: "2026-12-09" } as const;
    expect(missingStep(ok, offer)).toBeNull();
    expect(missingStep({}, offer)).toBe(1);
    expect(missingStep({ ...ok, portion: "large" }, offer)).toBe(2);
    expect(missingStep({ ...ok, start: "2026-12-08" }, offer)).toBe(3); // cutoff passed
    expect(missingStep({ ...ok, start: "2026-12-13" }, offer)).toBe(3); // Sunday
    expect(missingStep({ ...ok, days: 7 }, offer)).toBe(3);
  });

  test("frequencies narrow delivery days and require a valid id when offered", () => {
    const withFreq: Offer = {
      ...offer,
      frequencies: [
        { id: "frq_5", name: "Mon-Fri", weekdays: ["mon", "tue", "wed", "thu", "fri"] },
        { id: "frq_6", name: "Mon-Sat", weekdays: ["mon", "tue", "wed", "thu", "fri", "sat"] },
      ],
    };
    const ok = { plan: "balanced", portion: "medium", meals: ALL, days: 6, freq: "frq_5", start: "2026-12-09" } as const;
    expect(rulesFor(withFreq, "frq_5").deliveryDays).toEqual([1, 2, 3, 4, 5]);
    expect(missingStep(ok, withFreq)).toBeNull();
    expect(missingStep({ ...ok, freq: undefined }, withFreq)).toBe(3);
    expect(missingStep({ ...ok, freq: "frq_old" }, withFreq)).toBe(3);
    expect(missingStep({ ...ok, start: "2026-12-12" }, withFreq)).toBe(3); // Saturday is off on Mon-Fri
    expect(withDefaults({}, withFreq)).toMatchObject({ freq: "frq_5", days: 26, start: "2026-12-09" });
  });

  test("defaults keep valid picks", () =>
    expect(withDefaults({ meals: "lunch,dinner" }, offer)).toMatchObject({
      plan: "balanced",
      portion: "medium",
      meals: "lunch,dinner",
      days: 26,
      start: "2026-12-09",
    }));

  test("a combination no longer sold falls back to one that is", () =>
    expect(withDefaults({ plan: "balanced", portion: "large" }, offer)).toMatchObject({ portion: "medium" }));

  test("defaults fall back to the first duration when 26 is not offered and replace a stale start", () =>
    expect(withDefaults({ start: "2026-12-08" }, { ...offer, durations: [6, 12] })).toMatchObject({
      days: 6,
      start: "2026-12-09",
    }));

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

describe("changedPicks", () => {
  const same = { plan: "balanced", portion: "medium", meals: "lunch,dinner", days: 26 } as const;

  test("nothing changed: picks on sale, in any meal order, or not given at all", () => {
    expect(changedPicks({}, offer)).toBe(false);
    expect(changedPicks(same, offer)).toBe(false);
    expect(changedPicks({ ...same, meals: "dinner,lunch" }, offer)).toBe(false);
  });

  test("a given plan, portion, meals, freq or days that is no longer on sale", () => {
    for (const patch of [{ plan: "keto" }, { portion: "large" }, { meals: "lunch" }, { freq: "frq_gone" }, { days: 30 }] as const)
      expect(changedPicks({ ...same, ...patch }, offer)).toBe(true);
  });

  test("the start date is ignored", () => expect(changedPicks({ ...same, start: "2020-01-01" }, offer)).toBe(false));
});

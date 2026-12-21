import { expect, test } from "vitest";
import { type BarInput, barLines } from "../bar";

const quote = { pricePerDayAed: 100, discountAed: 240, discountLabel: "Monthly saving", discountPct: 10, totalAed: 2160, vatBps: 500, earnCoins: 0, earnAed: 0 };
const base: BarInput = { step: 3, planName: "Balanced", sizeName: "Medium", mealNames: ["Breakfast", "Lunch", "Dinner"], dayAed: 90, sold: true, days: 24, length: "24 delivery days, Mon-Sat", first: "Wed 16 Dec", quote };

test("step 1 prices a day of the plan the customer has picked, never a dash", () => {
  expect(barLines({ ...base, step: 1 })).toMatchObject({ what: "Balanced · Medium · 3 meals", big: "AED 90", sub: "a day · choose how big next", rows: [] });
});

test("step 2 names the choice and prices a day; the length comes next", () => {
  expect(barLines({ ...base, step: 2 })).toMatchObject({
    what: "Balanced · Medium · 3 meals",
    big: "AED 90",
    sub: "a day · choose how long next",
    rows: [["Plan", "Balanced"], ["Size", "Medium"], ["Meals", "Breakfast, Lunch, Dinner"]],
  });
});

test("step 3 shows the rate times the days; the total is the server's", () => {
  const out = barLines(base);
  expect(out.big).toBeNull();
  expect(out.sub).toBe("AED 90 a day × 24 days");
  expect(out.rows.map(([k]) => k)).toEqual(["Plan", "Size", "Meals", "Period", "First meal", "Monthly saving", "VAT"]);
  expect(out.rows.find(([k]) => k === "Monthly saving")).toEqual(["Monthly saving", "-AED 240"]);
});

test("custom dates still open show the rate and ask for both days", () => {
  const out = barLines({ ...base, sold: false, days: 0, first: null, quote: undefined });
  expect(out).toMatchObject({ big: "AED 90", sub: "a day · pick your first and last day" });
  expect(out.rows).toContainEqual(["Period", "Pick your first and last day"]);
  expect(out.rows).toContainEqual(["First meal", "Not picked"]);
});

test("a price on the way or a choice that is not sold says so", () => {
  expect(barLines({ ...base, quote: undefined }).sub).toBe("Updating the price");
  expect(barLines({ ...base, quote: null }).sub).toBe("Not sold, try other choices");
});

test("the bar says what the order earns once paid, to a visitor who has not signed in too, and nothing when it earns none", () => {
  const out = barLines({ ...base, quote: { ...quote, earnCoins: 64, earnAed: 6.4 } });
  expect(out.rows).toContainEqual(["Earns", "64 coins (AED 6.40) once it is paid"]);
  expect(barLines(base).rows.map(([k]) => k)).not.toContain("Earns");
});

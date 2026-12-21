import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DEFAULT_PICK_RULE, type MealTime, type PickRule } from "../../../lib/orders/meal-pick";
import { MealToggles } from "../meal-picker";

const times: MealTime[] = [
  { key: "breakfast", label: "Breakfast", icon: "sunrise" },
  { key: "snack", label: "Mid-morning snack", icon: "cookie" },
  { key: "lunch", label: "Lunch", icon: "sun" },
  { key: "tea", label: "Evening snack", icon: "cookie" },
  { key: "dinner", label: "Dinner", icon: "moon" },
];
const html = (value: string, rule: PickRule = DEFAULT_PICK_RULE) => renderToStaticMarkup(<MealToggles times={times} rule={rule} value={value} onChange={() => {}} />);
const rows = (out: string) => [...out.matchAll(/<button[^>]*>.*?<\/button>/g)].map((m) => m[0]);

test("one card per meal time, in order, each with the time of day from its sky", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out).toHaveLength(5);
  const words = out.map((row) => ["Early morning", "Morning", "Midday", "Evening", "Night"].find((w) => row.includes(`>${w}<`)));
  expect(words).toEqual(["Early morning", "Morning", "Midday", "Evening", "Night"]);
  expect(out.map((row) => times.findIndex((t) => row.includes(`>${t.label.replace(/-/g, "\u2011")}<`)))).toEqual([0, 1, 2, 3, 4]);
});

test("a picked card is pressed; the others are not", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out.map((row) => row.includes('aria-pressed="true"'))).toEqual([true, false, true, false, true]);
});

test("a meal that cannot come off is marked, and the hint says why", () => {
  const out = rows(html("breakfast,dinner"));
  expect(out.map((row) => row.includes('aria-disabled="true"'))).toEqual([true, false, false, false, true]);
  expect(html("breakfast,dinner")).toContain("Pick at least 2 meals");
});

test("the saved minimum decides which meals can come off, and the hint follows it", () => {
  expect(rows(html("breakfast,lunch,dinner")).some((row) => row.includes('aria-disabled="true"'))).toBe(false);
  expect(rows(html("breakfast,lunch,dinner", { minMeals: 3 })).map((row) => row.includes('aria-disabled="true"'))).toEqual([true, false, true, false, true]);
  expect(html("breakfast,lunch,dinner", { minMeals: 3 })).toContain("Pick at least 3 meals");
  expect(rows(html("breakfast", { minMeals: 1 })).map((row) => row.includes('aria-disabled="true"'))).toEqual([true, false, false, false, false]);
});

test("each card is painted with its own sky, dark text by day and white at night", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out[0]).toContain("linear-gradient(#ee9a9c, #fde9c2)");
  expect(out[4]).toContain("linear-gradient(#0d1530, #41528a)");
  expect(out.map((row) => row.includes("text-white"))).toEqual([false, false, false, false, true]);
  expect(out[4]).toContain("data-meal-moon");
  expect(out[4]).toContain("data-meal-star");
  expect(out[0]).toContain("data-meal-orb");
  expect(out.map((row) => row.includes("data-meal-cloud"))).toEqual([false, true, false, false, false]);
});

test("a picked card is full colour with a ring; an unpicked one is faded", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out[0]).toContain("var(--brand)");
  expect(out[1]).toContain("saturate-[.35]");
  expect(out[0]).not.toContain("saturate-[.35]");
});

test("the day line shows only the picked meals", () => {
  expect(html("breakfast,lunch,dinner").match(/border-\[3px\]/g)).toHaveLength(3);
});

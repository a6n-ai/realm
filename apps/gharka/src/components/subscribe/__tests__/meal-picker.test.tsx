import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { MealTime } from "../../../lib/orders/meal-pick";
import { MealToggles } from "../meal-picker";

const times: MealTime[] = [
  { key: "breakfast", label: "Breakfast", icon: "sunrise", main: false },
  { key: "snack", label: "Mid-morning snack", icon: "cookie", main: false },
  { key: "lunch", label: "Lunch", icon: "sun", main: true },
  { key: "tea", label: "Evening snack", icon: "cookie", main: false },
  { key: "dinner", label: "Dinner", icon: "moon", main: true },
];
const html = (value: string) => renderToStaticMarkup(<MealToggles times={times} value={value} onChange={() => {}} />);
const rows = (out: string) => [...out.matchAll(/<button[^>]*>.*?<\/button>/g)].map((m) => m[0]);

test("one row per meal time, in order, each with the time of day from its sky", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out).toHaveLength(5);
  const words = out.map((row) => ["Early morning", "Morning", "Midday", "Evening", "Night"].find((w) => row.includes(`>${w}<`)));
  expect(words).toEqual(["Early morning", "Morning", "Midday", "Evening", "Night"]);
  expect(out.map((row) => times.findIndex((t) => row.includes(`>${t.label}<`)))).toEqual([0, 1, 2, 3, 4]);
});

test("a picked row is pressed; the others are not", () => {
  const out = rows(html("breakfast,lunch,dinner"));
  expect(out.map((row) => row.includes('aria-pressed="true"'))).toEqual([true, false, true, false, true]);
});

test("a meal that cannot come off is marked, and the hint says why", () => {
  // Two picks, one of them main: dropping dinner leaves no main meal, dropping lunch leaves one.
  const out = rows(html("breakfast,dinner"));
  expect(out[0]).toContain('aria-disabled="true"');
  expect(out[4]).toContain('aria-disabled="true"');
  expect(out[2]).not.toContain('aria-disabled="true"');
  expect(html("breakfast,dinner")).toContain("Pick at least 2 meals, with lunch or dinner");
});

test("the day line shows only the picked meals", () => {
  expect(html("breakfast,lunch,dinner").match(/border-\[3px\]/g)).toHaveLength(3);
});

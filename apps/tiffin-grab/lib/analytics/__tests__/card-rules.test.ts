import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isValidAnalyticsCardCount } from "../card-rules";

const ROUTES = join(__dirname, "../../../src/routes/dashboard");
const TABS = readdirSync(join(ROUTES, "analytics"), { withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith(".tsx") && d.name !== "route.tsx")
  .map((d) => join(ROUTES, "analytics", d.name));
const PAGES = [...TABS, join(ROUTES, "notifications/analytics.tsx")];

describe("analytics stat card rules", () => {
  it("accepts only full rows of 4 or 8", () => {
    expect([3, 4, 5, 7, 8, 12].filter(isValidAnalyticsCardCount)).toEqual([4, 8]);
  });

  it.each(PAGES)("%s uses AnalyticsStatCards and its rows-typed skeleton", (file) => {
    const src = readFileSync(file, "utf8");
    if (!src.includes("StatCards")) return;
    expect(src).not.toMatch(/<StatCards\b/);
    // The rows-typed twin keeps the loading state at 4 or 8 cards.
    expect(src).not.toMatch(/<StatCardsSkeleton\b/);
    expect(src).not.toMatch(/<AnalyticsStatCardsSkeleton(?![^>]*\brows=)/);
  });

  it("finds the stat cards it checks", () => {
    expect(PAGES.filter((f) => readFileSync(f, "utf8").includes("StatCards")).length).toBeGreaterThan(5);
  });
});

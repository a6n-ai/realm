import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEMPLATES, templateOf, weeklyLimits } from "../templates";
import { siteForPlanType } from "@/lib/brand";
import { planTypeForHost } from "@/lib/routing/apex";

const app = { minTiffinsPerWeek: 3, maxTiffinsPerWeek: 7 };
const none = { minUnitsPerWeek: null, maxUnitsPerWeek: null };

describe("weeklyLimits", () => {
  it("uses the app-wide limits for a days template with no category limits", () => {
    expect(weeklyLimits(none, TEMPLATES.tiffin, app)).toEqual({ min: 3, max: 7 });
  });
  it("uses the template defaults for a quantity template", () => {
    expect(weeklyLimits(none, TEMPLATES.healthy, app)).toEqual({ min: 2, max: 14 });
  });
  it("prefers each limit the category sets", () => {
    expect(weeklyLimits({ minUnitsPerWeek: 4, maxUnitsPerWeek: 10 }, TEMPLATES.healthy, app)).toEqual({ min: 4, max: 10 });
    expect(weeklyLimits({ minUnitsPerWeek: 5, maxUnitsPerWeek: null }, TEMPLATES.tiffin, app)).toEqual({ min: 5, max: 7 });
  });
});

describe("a meal style's own settings", () => {
  const bowls = { template: "tiffin" as const, name: "Power Bowls", mealStyle: "bowls" };
  it("win over the defaults, and blank keeps them", () => {
    expect(templateOf(bowls)).toMatchObject({ unit: "power bowl", maxWeeksPerDelivery: 2 });
    expect(templateOf({ ...bowls, unitLabel: "bowl", maxWeeksPerDelivery: 4 })).toMatchObject({ unit: "bowl", maxWeeksPerDelivery: 4 });
  });
  it("mean nothing on an ordinary category", () => {
    expect(templateOf({ template: "tiffin", unitLabel: "bowl", maxWeeksPerDelivery: 4 })).toEqual(TEMPLATES.tiffin);
  });
});

describe("template lookups", () => {
  it("picks the template from the host prefix", () => {
    expect(planTypeForHost("Health.TiffinGrab.ca")).toBe("healthy");
    expect(planTypeForHost("healthy.example.com")).toBe("tiffin");
    expect(planTypeForHost(null)).toBe("tiffin");
  });
  it("falls back to TiffinGrab for an unknown plan type", () => {
    expect(siteForPlanType("healthy")).toBe("healthgrab");
    expect(siteForPlanType("nope")).toBe("tiffingrab");
    expect(siteForPlanType(null)).toBe("tiffingrab");
  });
});

describe("no template name comparisons", () => {
  it("leaves none in lib/ or app/", () => {
    const root = join(__dirname, "../../..");
    const compare = /(planType|template|mode|planTypeForHost\([^;]*\))\s*[!=]==?\s*["'](healthy|tiffin)["']/;
    const hits = ["lib", "app"].flatMap((dir) =>
      (readdirSync(join(root, dir), { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
        .filter((f) => compare.test(readFileSync(join(root, dir, f), "utf8")))
        .map((f) => `${dir}/${f}`));
    expect(hits).toEqual([]);
  });
});

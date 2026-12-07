import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/mode/current-mode", () => ({ currentMode: vi.fn() }));

import { quoteModeQuery, renewMeta, subscribeMeta, wizardPlanType } from "../page-meta";

describe("subscribeMeta", () => {
  it("keeps the Indian wizard strings", () => {
    expect(subscribeMeta("tiffin")).toEqual({
      title: "Build your tiffin plan | TiffinGrab",
      description: "Pick your diet, meal size, add-ons, delivery days and weeks, and see the total before you pay.",
    });
    expect(subscribeMeta(null)).toEqual(subscribeMeta("tiffin"));
  });

  it("names the meal plan for Health", () => {
    expect(subscribeMeta("healthy")).toEqual({
      title: "Build your meal plan | HealthGrab",
      description: "Pick your meal size, meals a week, delivery days and weeks, and see the total before you pay.",
    });
  });

  it("never says bowls", () => {
    for (const mode of ["tiffin", "healthy", null] as const) {
      const { title, description } = subscribeMeta(mode);
      expect(`${title} ${description}`.toLowerCase()).not.toContain("bowl");
    }
  });
});

describe("wizardPlanType", () => {
  it("keeps an Indian mode and falls back to tiffin", () => {
    expect(wizardPlanType(null)).toBe("tiffin");
    expect(wizardPlanType(undefined)).toBe("tiffin");
    expect(wizardPlanType("tiffin")).toBe("tiffin");
    expect(wizardPlanType("healthy")).toBe("tiffin");
  });
});

describe("quoteModeQuery", () => {
  const plans = [{ key: "veg", planType: "tiffin" as const }, { key: "healthy", planType: "healthy" as const }];
  const open = { plans, mealSizes: [{ planKey: "veg" }, { planKey: "healthy" }] };
  const closed = { plans, mealSizes: [{ planKey: "veg" }] };

  it("names the quoted meal plan's mode and keeps every param", () => {
    for (const cookie of [null, "tiffin"] as const) {
      expect(quoteModeQuery(open, { p: "healthy", u: "3,4", ref: "AB12" }, cookie)).toBe("?p=healthy&u=3%2C4&ref=AB12&mode=healthy");
    }
  });

  it("leaves an explicit mode alone", () => {
    expect(quoteModeQuery(open, { p: "healthy", mode: "tiffin" }, null)).toBeNull();
    expect(quoteModeQuery(open, { p: "healthy", mode: "healthy" }, null)).toBeNull();
  });

  it("changes nothing when Health is closed or already chosen", () => {
    expect(quoteModeQuery(closed, { p: "healthy" }, null)).toBeNull();
    expect(quoteModeQuery(open, { p: "healthy" }, "healthy")).toBeNull();
  });

  it("brings an Indian quote back from a Health cookie, Health open or closed", () => {
    for (const catalog of [open, closed]) {
      expect(quoteModeQuery(catalog, { p: "veg", c: "SAVE5" }, "healthy")).toBe("?p=veg&c=SAVE5&mode=tiffin");
    }
    expect(quoteModeQuery(open, { p: "veg", mode: "tiffin" }, "healthy")).toBeNull();
  });

  it("changes nothing for an Indian plan without a Health cookie, or an unknown or missing plan", () => {
    expect(quoteModeQuery(open, { p: "veg" }, "tiffin")).toBeNull();
    expect(quoteModeQuery(open, { p: "veg" }, null)).toBeNull();
    expect(quoteModeQuery(open, { p: "gone" }, null)).toBeNull();
    expect(quoteModeQuery(open, { c: "SAVE5" }, null)).toBeNull();
  });
});

describe("renewMeta", () => {
  it("titles only the Health form", () => {
    expect(renewMeta("health").title).toBe("Build your meal plan | HealthGrab");
    expect(renewMeta("wizard")).toEqual({});
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/mode/current-mode", () => ({ currentMode: vi.fn() }));

import { renewMeta, subscribeMeta, wizardPlanType } from "../page-meta";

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

describe("renewMeta", () => {
  it("titles only the Health form", () => {
    expect(renewMeta("health").title).toBe("Build your meal plan | HealthGrab");
    expect(renewMeta("wizard")).toEqual({});
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrderSummary } from "../order-summary";
import type { PricingResult } from "@/lib/pricing";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import { mealCheckoutFacts } from "@/lib/health-form/meal-form";
import { healthCatalog } from "@/components/health-form/__tests__/fixtures";

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));

const sel = {
  mealSizeId: "m", frequencyKey: "f", eatingDays: ["mon", "wed", "fri"], persons: 1, mealSlots: [],
  includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: "2026-09-21", planKey: null,
} as WizardSelections;

const result = {
  lineItems: [{ label: "Tiffins (12 × $10.00)", amount: 120 }],
  adjustments: [{ label: "4-week discount", amount: 10 }],
  taxLines: [{ name: "HST", ratePct: 13, amount: 14.3 }],
  taxTotal: 14.3, tiffinCount: 12, perTiffinPrice: 10,
  subtotal: 120, total: 124.3,
} as unknown as PricingResult;

describe("OrderSummary", () => {
  afterEach(cleanup);
  it("shows quantity, day pills and start date", () => {
    render(<OrderSummary selections={sel} result={result} editHref="/subscribe" />);
    expect(screen.getByText("3 tiffins a week × 4 weeks = 12 tiffins")).toBeTruthy();
    expect(screen.getByText("Wed")).toBeTruthy();
    expect(screen.getByText(/Starts Mon, Sep 21/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/subscribe");
  });
  it("onEdit renders a button that stays on the page instead of a link", () => {
    const onEdit = vi.fn();
    render(<OrderSummary selections={sel} result={result} onEdit={onEdit} />);
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
  it("displays server amounts verbatim without a duplicate savings note", () => {
    render(<OrderSummary selections={sel} result={result} editHref="/subscribe" />);
    expect(screen.getByText("$124.30")).toBeTruthy();
    expect(screen.getByText("−$10.00")).toBeTruthy();
    expect(screen.queryByText(/You save/)).toBeNull();
  });
  it("shows the delivery count, and the subtotal above the discounts", () => {
    render(<OrderSummary selections={sel} result={{ ...result, tiffinCount: 24, deliveryCount: 16 }} editHref="/subscribe" />);
    expect(screen.getByText(/16 deliveries · some tiffins share a trip/)).toBeTruthy();
    const text = screen.getByLabelText("Price breakdown").textContent ?? "";
    expect(text.indexOf("Subtotal")).toBeLessThan(text.indexOf("4-week discount"));
  });
  it("pins the Indian order lines", () => {
    render(<OrderSummary selections={sel} result={{ ...result, tiffinCount: 12, deliveryCount: 12 } as PricingResult} editHref="/subscribe" />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("3 tiffins a week × 4 weeks = 12 tiffins");
    expect(text).toContain("12 deliveries");
    const group = screen.getByLabelText("Eating days");
    for (const d of ["Mon", "Wed", "Fri"]) expect(group.textContent).toContain(d);
  });

  describe("for a meal plan", () => {
    const mealSel: WizardSelections = {
      ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun_wed", eatingDays: ["sun", "wed"],
      durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4],
      dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }, { delivery: 1, dishId: "d2", quantity: 1 }],
    };

    const mealResult = { ...result, lineItems: [{ label: "Meals (28 × $12.00)", amount: 336 }], adjustments: [], taxLines: [], tiffinCount: 28, deliveryCount: 8 } as unknown as PricingResult;

    it("states meals a week, the split and the chosen dishes", () => {
      const meals = mealCheckoutFacts(healthCatalog(), mealSel, { d1: "Dish one", d2: "Dish two" })!;
      render(<OrderSummary selections={mealSel} meals={meals} result={mealResult} editHref="/subscribe" />);
      const text = document.body.textContent ?? "";
      expect(text).toContain("7 meals a week × 4 weeks = 28 meals");
      expect(text).toContain("Wed 3 · Sun 4");
      expect(text).toContain("8 deliveries");
      expect(text).not.toContain("share a trip");
      expect(screen.queryByLabelText("Eating days")).toBeNull();
      expect(text).not.toMatch(/tiffin|bowl/i);
      const dishes = screen.getByLabelText("Chosen dishes").textContent ?? "";
      expect(dishes).toContain("Sun, Dec 13: Dish one × 2");
      expect(dishes).toContain("Wed, Dec 16: Dish two × 1");
    });

    it("states a trial in meals and omits the dish list when none are chosen", () => {
      const trialSel = { ...mealSel, unitsPerDelivery: undefined, dishPicks: undefined, durationWeeks: 1, frequencyKey: "sun", trialDays: 5 };
      const catalog = healthCatalog({ trial: true });
      const meals = mealCheckoutFacts(catalog, { ...trialSel, mealSizeId: "msz_trial" }, {})!;
      render(<OrderSummary selections={trialSel} meals={meals} result={{ ...mealResult, tiffinCount: 5, deliveryCount: 1 }} editHref="/subscribe" />);
      const text = document.body.textContent ?? "";
      expect(text).toContain("5 meals");
      expect(text).not.toContain("a week");
      expect(text).toContain("1 delivery");
      expect(text).not.toMatch(/tiffin|bowl/i);
      expect(screen.queryByLabelText("Chosen dishes")).toBeNull();
    });
  });
});

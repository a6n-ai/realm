// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrderSummary } from "../order-summary";
import type { PricingResult } from "@/lib/pricing";
import type { WizardSelections } from "@/lib/wizard/selections";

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
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { StepBundle } from "../steps/step-bundle";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { WizardSelections } from "@/lib/wizard/selections";

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));

function meal(key: string, opts: { trial?: boolean } = {}) {
  return {
    publicId: `msz_${key}`,
    key,
    name: key,
    description: null,
    planKey: "veg",
    tier: "budget" as const,
    components: [],
    items: [], swapRules: [],
    kcalMin: 400,
    kcalMax: 600,
    proteinG: null,
    carbsG: null,
    fatG: null,
    basePrice: 10,
    discountType: "none" as const,
    discountValue: 0,
    trial: opts.trial ?? false,
    custom: false,
    priceable: true, servesWeekends: true,
  };
}

const catalog: ClientCatalogSnapshot = {
  plans: [{ publicId: "pln_veg", key: "veg", name: "Veg", description: null, planType: "tiffin", foodCategory: "tiffin", offeredSlots: [], allowedStartDays: [] }],
  mealSizes: [meal("small_thali"), meal("trial_thali", { trial: true })],
  frequencies: [],
  durations: [],
  zones: [],
};

const selections: WizardSelections = {
  planKey: "veg",
  mealSizeId: "",
  frequencyKey: "5_day",
  persons: 1,
  mealSlots: [],
  includeSaturday: false,
  includeSunday: false,
  durationWeeks: 1,
  startDate: "",
};

describe("StepBundle trial sizes", () => {
  it("hides trial sizes when trials are off", () => {
    render(<StepBundle catalog={catalog} selections={selections} set={vi.fn()} />);
    expect(screen.getByText("small_thali")).toBeDefined();
    expect(screen.queryByText("trial_thali")).toBeNull();
  });

  it("shows a trial size as its own Try-first card when trials are open", () => {
    render(
      <StepBundle
        catalog={catalog}
        selections={selections}
        set={vi.fn()}
        trial={{ maxDays: 3, weekdays: ["mon", "wed", "fri"] }}
      />,
    );
    expect(screen.getByText("trial_thali")).toBeDefined();
    expect(screen.getByText("New here? Try a tiffin first")).toBeDefined();
    expect(screen.getByText("Try first")).toBeDefined();
  });
});

describe("StepBundle kcal pill", () => {
  it("hides the kcal pill for a size with no kcal (custom meals are 0–0)", () => {
    const zero = { ...meal("custom_zero"), kcalMin: 0, kcalMax: 0 };
    render(<StepBundle catalog={{ ...catalog, mealSizes: [zero] }} selections={{ ...selections, mealSizeId: zero.publicId }} set={vi.fn()} />);
    // Every card shows its kcal beside the name; the 0–0 one shows none.
    const card = screen.getByText("custom_zero").closest("button")!;
    expect(card.textContent).not.toMatch(/kcal/);
  });
  it("shows it when kcal is set", () => {
    render(<StepBundle catalog={catalog} selections={{ ...selections, mealSizeId: "msz_small_thali" }} set={vi.fn()} />);
    expect(screen.getAllByText("400–600 kcal").length).toBeGreaterThan(0);
  });
});

describe("StepBundle most popular", () => {
  it("puts the best sellers first and takes them out of the list below", () => {
    const sizes = [meal("small_thali"), meal("big_thali"), meal("mid_thali")];
    const { container } = render(<StepBundle catalog={{ ...catalog, mealSizes: sizes }} selections={selections} set={vi.fn()} popular={["msz_mid_thali", "msz_nope"]} />);
    const view = within(container);
    expect(view.getByText("Best sellers")).toBeDefined();
    // Shown once, in the popular row; unknown ids are ignored.
    expect(view.getAllByText("mid_thali")).toHaveLength(1);
    // Always two: the ranked one plus a catalog top-up.
    expect(view.getAllByText("Best seller")).toHaveLength(2);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import type { WizardSelections } from "@/lib/wizard/selections";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

const trackMeta = vi.hoisted(() => vi.fn());
const gtagEvent = vi.hoisted(() => vi.fn());
vi.mock("@foundry/meta-pixel/client", () => ({ trackMeta }));
vi.mock("@foundry/google-analytics/client", () => ({ gtagEvent }));
vi.mock("@/lib/meta/actions", () => ({ sendMetaClientEvent: vi.fn() }));

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `$${n}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: { error: vi.fn() } }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
const reprice = vi.hoisted(() => vi.fn());
vi.mock("@/lib/wizard/actions", () => ({ reprice, validatePostal: vi.fn() }));
vi.mock("@/lib/wizard/selections", async (orig) => ({
  ...(await orig<typeof import("@/lib/wizard/selections")>()),
  nextBlockedReason: () => null,
  firstBlockedStep: () => null,
  reconcileSelections: (_c: unknown, s: unknown) => s,
}));
vi.mock("../steps/step-baseline", () => ({ StepBaseline: () => null }));
vi.mock("../steps/step-bundle", () => ({ StepBundle: () => null }));
vi.mock("../steps/step-schedule", () => ({ StepSchedule: () => null }));
vi.mock("../steps/step-duration", () => ({
  StepDuration: ({ result }: { result: { total: number } | null }) => <p>{result ? `total ${result.total}` : "no total"}</p>,
}));
vi.mock("../best-deal", () => ({ BestDeal: () => null }));

const picks: WizardSelections = {
  planKey: "veg",
  mealSizeId: "msz_small_thali",
  frequencyKey: "5_day",
  eatingDays: ["mon", "tue", "wed", "thu", "fri"],
  persons: 1,
  mealSlots: [],
  includeSaturday: false,
  includeSunday: false,
  durationWeeks: 1,
  startDate: "2026-07-20",
};
const catalog = {
  plans: [{ key: "veg", planType: "tiffin", foodCategory: "tiffin", offeredSlots: [] }],
  mealSizes: [{ publicId: "msz_small_thali", key: "small_thali", name: "Small thali", planKey: "veg", trial: false, basePrice: 10, discountType: "none" }],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;

describe("Wizard add-to-cart events", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({
      pricing: { lineItems: [], adjustments: [], tiffinCount: 5, perTiffinPrice: 10, subtotal: 50, total: 50, taxTotal: 0 },
      appliedCoupons: [],
      paymentMethods: [],
      coinBalance: null,
      coinsToEarn: null,
    });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  it("pins the add-to-cart events", async () => {
    render(<Wizard catalog={catalog} closeHref="/me" origin="renew" initial={picks} quote={{ picks, codes: [] }} />);
    await screen.findByText("total 50");
    fireEvent.click(screen.getByRole("button", { name: /continue to checkout/i }));
    expect(trackMeta).toHaveBeenCalledWith(
      "AddToCart",
      { content_ids: ["veg", "small_thali"], content_type: "product", value: 50, currency: "CAD", num_items: 1 },
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(gtagEvent).toHaveBeenCalledWith("add_to_cart", {
      value: 50,
      currency: "CAD",
      items: [{ item_id: "veg", quantity: 1 }, { item_id: "small_thali", quantity: 1 }],
    });
  });

  // Google Merchant lands shoppers here: the first screen states the plan total and the terms.
  it("shows the plan total and the terms links on the screen a filled link opens", async () => {
    render(<Wizard catalog={catalog} closeHref="/me" initial={picks} quote={{ picks, codes: [] }} />);
    await screen.findByText("total 50");
    // Both: the listed per-tiffin price and the plan total.
    expect(await screen.findByText(/\/tiffin · 5 tiffins, 1 week: \$50 before tax$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
  });

  it("says the price differs only when the link carried an estimate to differ from", async () => {
    const other = { ...picks, durationWeeks: picks.durationWeeks + 3 };
    const { unmount } = render(<Wizard catalog={catalog} closeHref="/" initial={picks} quote={{ picks: other, codes: [] }} />);
    await screen.findByText("total 50");
    expect(screen.getByText("Changed from your estimate")).toBeTruthy();
    unmount();
    render(<Wizard catalog={catalog} closeHref="/" initial={picks} quote={{ picks: other, codes: [], partial: true }} />);
    await screen.findByText("total 50");
    expect(screen.queryByText("Changed from your estimate")).toBeNull();
  });
});

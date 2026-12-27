// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import type { WizardSelections } from "@/lib/wizard/selections";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));

const mockRouter = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => mockRouter }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: { error: vi.fn() } }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
vi.mock("@/lib/wizard/actions", () => ({
  reprice: vi.fn().mockResolvedValue({
    pricing: { lineItems: [], adjustments: [], tiffinCount: 5, perTiffinPrice: 10, subtotal: 50, total: 50, taxTotal: 0 },
    appliedCoupons: [],
    paymentMethods: [],
    coinBalance: null,
    coinsToEarn: null,
  }),
  validatePostal: vi.fn().mockResolvedValue({ served: true, zone: { publicId: "zn_1", name: "Downtown", slotWindow: "6-8pm" } }),
}));
// The builder's steps are covered elsewhere; this only needs the last step's button to be live.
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
  StepDuration: (p: { minStartDate?: string | null; lastTiffin?: string | null }) => <p>{`min=${p.minStartDate ?? "none"} last=${p.lastTiffin ?? "none"}`}</p>,
}));
vi.mock("../best-deal", () => ({ BestDeal: () => null }));

const pick = (planKey: string): WizardSelections => ({
  planKey,
  mealSizeId: "msz_small_thali",
  frequencyKey: "5_day",
  persons: 1,
  mealSlots: [],
  includeSaturday: false,
  includeSunday: false,
  durationWeeks: 1,
  startDate: "2026-07-20",
});
const catalog = {
  plans: [
    { key: "veg", foodCategory: "tiffin" },
    { key: "fit", foodCategory: "health" },
  ],
  mealSizes: [],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;
const renewalWindows = { tiffin: { earliestStart: "2026-12-01", lastTiffin: "2026-11-30" } };

describe("Wizard start bound follows the picked plan's food category", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  it("bounds a plan whose category has a running plan", () => {
    render(<Wizard catalog={catalog} closeHref="/me" origin="subscribe" initial={pick("veg")} quote={{ picks: pick("veg"), codes: [] }} renewalWindows={renewalWindows} />);
    expect(screen.getByText("min=2026-12-01 last=2026-11-30")).toBeTruthy();
  });

  it("leaves a plan of another category free to start before that plan ends", () => {
    render(<Wizard catalog={catalog} closeHref="/me" origin="subscribe" initial={pick("fit")} quote={{ picks: pick("fit"), codes: [] }} renewalWindows={renewalWindows} minStartDate="2026-12-01" lastTiffin="2026-11-30" />);
    expect(screen.getByText("min=none last=none")).toBeTruthy();
  });
});

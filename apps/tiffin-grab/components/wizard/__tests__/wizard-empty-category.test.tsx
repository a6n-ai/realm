// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n}` }));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: { error: vi.fn() } }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
vi.mock("@/lib/wizard/actions", () => ({
  reprice: vi.fn().mockReturnValue(new Promise(() => {})),
  validatePostal: vi.fn(),
}));
vi.mock("@/lib/wizard/selections", async (orig) => ({
  ...(await orig<typeof import("@/lib/wizard/selections")>()),
  nextBlockedReason: () => null,
  firstBlockedStep: () => null,
  reconcileSelections: (_c: unknown, s: unknown) => s,
}));
vi.mock("../steps/step-baseline", () => ({ StepBaseline: () => <p>baseline</p> }));
vi.mock("../steps/step-bundle", () => ({ StepBundle: () => null }));
vi.mock("../steps/step-schedule", () => ({ StepSchedule: () => null }));
vi.mock("../steps/step-duration", () => ({ StepDuration: () => null }));
vi.mock("../best-deal", () => ({ BestDeal: () => null }));

const catalog = {
  plans: [{ key: "veg", planType: "tiffin", foodCategory: "tiffin", offeredSlots: [] }],
  mealSizes: [],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;

describe("Wizard with a mode", () => {
  afterEach(() => { cleanup(); sessionStorage.clear(); });

  it("says so when the template has no plan, and offers no other plans", () => {
    render(<Wizard catalog={catalog} closeHref="/" initialPlanType="healthy" />);
    expect(screen.getByRole("heading", { name: "No Health plans are open right now" })).toBeTruthy();
    expect(screen.getByText("See Indian plans").closest("a")?.getAttribute("href")).toBe("/subscribe?mode=tiffin");
    expect(screen.queryByText("baseline")).toBeNull();
  });

  it("builds a plan when the template has one", () => {
    render(<Wizard catalog={catalog} closeHref="/" initialPlanType="tiffin" />);
    expect(screen.getByText("baseline")).toBeTruthy();
  });
});

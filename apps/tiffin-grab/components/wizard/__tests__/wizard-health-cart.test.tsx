// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import { WIZARD_ORIGIN_KEY, WIZARD_STORAGE_KEY } from "@/lib/wizard/session";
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
vi.mock("../steps/step-baseline", () => ({
  StepBaseline: ({ selections }: { selections: { planKey: string | null } }) => <p data-testid="plan">{selections.planKey}</p>,
}));
vi.mock("../steps/step-bundle", () => ({
  StepBundle: ({ catalog, selections }: { catalog: ClientCatalogSnapshot; selections: Record<string, unknown> & { planKey: string | null } }) => (
    <div>
      <ul data-testid="sizes">{catalog.mealSizes.filter((m) => m.planKey === selections.planKey).map((m) => <li key={m.publicId}>{m.name}</li>)}</ul>
      <p data-testid="split">{JSON.stringify(selections.unitsPerDelivery ?? null)}</p>
    </div>
  ),
}));
vi.mock("../steps/step-schedule", () => ({ StepSchedule: () => null }));
vi.mock("../steps/step-duration", () => ({ StepDuration: () => null }));
vi.mock("../best-deal", () => ({ BestDeal: () => null }));

const catalog = {
  plans: [
    { key: "veg", planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["lunch"] },
    { key: "fit", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"] },
  ],
  mealSizes: [
    { publicId: "msz_veg", key: "veg_std", name: "Indian thali", planKey: "veg", trial: false, priceable: true, basePrice: 11, discountType: "none", discountValue: 0 },
    { publicId: "msz_fit", key: "fit_std", name: "Health meal", planKey: "fit", trial: false, priceable: true, basePrice: 14, discountType: "none", discountValue: 0 },
  ],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;

describe("Wizard with a Health cart saved in this tab", () => {
  afterEach(() => { cleanup(); sessionStorage.clear(); });

  it("never restores a saved Health cart", () => {
    sessionStorage.setItem(WIZARD_ORIGIN_KEY, "subscribe");
    sessionStorage.setItem(
      WIZARD_STORAGE_KEY,
      JSON.stringify({ planKey: "fit", mealSizeId: "msz_fit", frequencyKey: "sun_wed", eatingDays: [], persons: 1, mealSlots: [], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4] }),
    );
    render(<Wizard catalog={catalog} closeHref="/" initialPlanType="tiffin" origin="subscribe" />);
    expect(screen.getByTestId("plan").textContent).toBe("veg");
    expect(screen.getByTestId("sizes").textContent).toBe("Indian thali");
    expect(screen.getByTestId("split").textContent).toBe("null");
  });
});

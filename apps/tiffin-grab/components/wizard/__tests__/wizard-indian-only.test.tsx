// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import { wizardPlanType } from "@/lib/health-form/page-meta";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

vi.mock("@/lib/mode/current-mode", () => ({ currentMode: vi.fn() }));
vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n}` }));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
vi.mock("@foundry/ui/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
vi.mock("@/lib/wizard/actions", () => ({
  reprice: vi.fn().mockReturnValue(new Promise(() => {})),
  validatePostal: vi.fn(),
}));
vi.mock("../steps/step-baseline", () => ({
  StepBaseline: ({ catalog }: { catalog: ClientCatalogSnapshot }) => <ul>{catalog.plans.map((p) => <li key={p.key}>{p.name}</li>)}</ul>,
}));
vi.mock("../steps/step-bundle", () => ({
  StepBundle: ({ catalog, selections }: { catalog: ClientCatalogSnapshot; selections: { planKey: string | null } }) => (
    <ul>{catalog.mealSizes.filter((m) => m.planKey === selections.planKey).map((m) => <li key={m.publicId}>{m.name}</li>)}</ul>
  ),
}));
vi.mock("../steps/step-schedule", () => ({ StepSchedule: () => null }));
vi.mock("../steps/step-duration", () => ({ StepDuration: () => null }));
vi.mock("../best-deal", () => ({ BestDeal: () => null }));

const size = (publicId: string, name: string, planKey: string) => ({ publicId, key: publicId, name, planKey, trial: false, priceable: true, basePrice: 12, discountType: "none", discountValue: 0 });

// Health first: without the filter the wizard preselects it.
const mixed = {
  plans: [
    { key: "fit", name: "Health plan", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"] },
    { key: "veg", name: "Veg plan", planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["lunch"] },
  ],
  mealSizes: [size("msz_fit", "Health meal", "fit"), size("msz_veg", "Indian thali", "veg")],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;

const tiffinOnly = { ...mixed, plans: mixed.plans.slice(1), mealSizes: mixed.mealSizes.slice(1) };

describe("the Indian wizard", () => {
  afterEach(() => { cleanup(); sessionStorage.clear(); });

  it("lists no Health plan or size with initialPlanType tiffin", () => {
    render(<Wizard catalog={mixed} closeHref="/" initialPlanType={wizardPlanType(null)} />);
    expect(screen.getByText("Veg plan")).toBeTruthy();
    expect(screen.getByText("Indian thali")).toBeTruthy();
    expect(screen.queryByText(/Health plan/)).toBeNull();
    expect(screen.queryByText("Health meal")).toBeNull();
  });

  it("renders a tiffin-only catalog the same with or without initialPlanType", () => {
    const html = (el: React.ReactElement) => {
      const { container } = render(el);
      const out = container.innerHTML;
      cleanup();
      sessionStorage.clear();
      return out;
    };
    const without = html(<Wizard catalog={tiffinOnly} closeHref="/" />);
    expect(without).toContain("Veg plan");
    expect(html(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType={wizardPlanType(null)} />)).toBe(without);
  });
});

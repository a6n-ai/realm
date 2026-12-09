// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Wizard } from "../wizard";
import { startWash, cancelWash } from "@/components/customer/shell/mode-wash";
import { modeOptions } from "@/lib/health-form/page-meta";
import { setMode } from "@/lib/mode/actions";
import { WIZARD_ORIGIN_KEY, WIZARD_STORAGE_KEY } from "@/lib/wizard/session";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/mode/actions", () => ({ setMode: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/mode/current-mode", () => ({ currentMode: vi.fn() }));
vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n}` }));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@foundry/ui/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
vi.mock("@/lib/wizard/actions", () => ({
  reprice: vi.fn().mockReturnValue(new Promise(() => {})),
  validatePostal: vi.fn(),
}));
vi.mock("../steps/step-baseline", () => ({ StepBaseline: () => null }));
vi.mock("../steps/step-bundle", () => ({
  StepBundle: ({ set }: { set: (patch: { mealSizeId: string }) => void }) => <button type="button" onClick={() => set({ mealSizeId: "msz_veg" })}>Indian thali</button>,
}));
vi.mock("../steps/step-schedule", () => ({ StepSchedule: () => null }));
vi.mock("../steps/step-duration", () => ({ StepDuration: () => null }));
vi.mock("../best-deal", () => ({
  BestDeal: ({ set }: { set: (patch: { durationWeeks: number }) => void }) => <button type="button" onClick={() => set({ durationWeeks: 8 })}>Use this deal</button>,
}));
vi.mock("../addons-panel", () => ({
  AddonsPanel: ({ set }: { set: (patch: { addonSelections: { key: string; qty: number }[] }) => void }) => <button type="button" onClick={() => set({ addonSelections: [{ key: "roti", qty: 1 }] })}>Add roti</button>,
}));

const tiffinOnly = {
  plans: [{ key: "veg", name: "Veg plan", planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["lunch"] }],
  mealSizes: [{ publicId: "msz_veg", key: "veg_std", name: "Indian thali", planKey: "veg", trial: false, priceable: true, basePrice: 11, discountType: "none", discountValue: 0 }],
  frequencies: [],
  durations: [],
} as unknown as ClientCatalogSnapshot;

const picks: WizardSelections = { ...initialSelections, planKey: "veg", mealSizeId: "msz_veg", mealSlots: ["lunch"], durationWeeks: 4, startDate: "2030-02-04" };
const both = modeOptions(["healthy", "tiffin"]);
const toggle = () => screen.getByRole("switch", { name: "Health" });
const asks = () => screen.queryByRole("dialog", { name: "Switch to Health plans?" });

describe("the Indian wizard's Health toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, "", "/subscribe");
  });
  afterEach(() => { cleanup(); cancelWash(); sessionStorage.clear(); });

  it("Health closed: no switch, the same page as today", () => {
    const html = (el: React.ReactElement) => {
      const { container } = render(el);
      expect(screen.queryByRole("switch")).toBeNull();
      const out = container.innerHTML;
      cleanup();
      return out;
    };
    const today = html(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" />);
    expect(html(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={modeOptions(["tiffin"])} />)).toBe(today);
  });

  it("Health open: the switch sits in the top bar, off", () => {
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} />);
    expect(within(screen.getByRole("banner")).getByRole("switch", { name: "Health" }).getAttribute("aria-checked")).toBe("false");
  });

  it("ends the wash that brought the customer here", () => {
    startWash("tiffin", { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect });
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} />);
    expect(document.querySelector("[data-mode-wash]")).toBeNull();
  });

  it("an untouched quoted cart switches without asking and drops the saved draft", async () => {
    sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify(picks));
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} initial={picks} quote={{ picks, codes: [] }} />);
    fireEvent.click(toggle());
    expect(asks()).toBeNull();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/subscribe?mode=healthy"));
    expect(setMode).toHaveBeenCalledWith("healthy");
    expect(sessionStorage.getItem(WIZARD_STORAGE_KEY)).toBeNull();
  });

  it("a picked size makes it ask", () => {
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} />);
    fireEvent.click(screen.getByRole("button", { name: "Indian thali" }));
    fireEvent.click(toggle());
    expect(asks()).toBeTruthy();
    expect(setMode).not.toHaveBeenCalled();
  });

  it("taking the best deal on a quoted cart makes it ask", () => {
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} initial={picks} quote={{ picks, codes: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Use this deal" }));
    fireEvent.click(toggle());
    expect(asks()).toBeTruthy();
  });

  it("an extra added in the phone sheet on a prefilled cart makes it ask", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    const catalog = { ...tiffinOnly, addonsByCategory: { lunch: [{ key: "roti", name: "Roti", planKey: "veg", category: "lunch", pricePerTiffin: 1, maxQty: 4 }] } } as unknown as ClientCatalogSnapshot;
    render(<Wizard catalog={catalog} closeHref="/" initialPlanType="tiffin" modes={both} initial={picks} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Add roti" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(toggle());
    expect(asks()).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("a cart restored from this tab makes it ask", () => {
    sessionStorage.setItem(WIZARD_ORIGIN_KEY, "subscribe");
    sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify(picks));
    render(<Wizard catalog={tiffinOnly} closeHref="/" initialPlanType="tiffin" modes={both} />);
    fireEvent.click(toggle());
    expect(asks()).toBeTruthy();
  });
});

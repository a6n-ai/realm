// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIZARD_POSTAL_KEY, WIZARD_STORAGE_KEY, QUOTE_CODES_KEY } from "@/lib/wizard/session";
import { initialSelections } from "@/lib/wizard/selections";
import { HealthForm } from "../health-form";
import type { HealthFormProps } from "../use-health-form";
import { healthCatalog, healthProps, releasedWeeks, SUN, SUN_WED } from "./fixtures";

const refresh = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const setMode = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const reprice = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace, back: vi.fn(), refresh }) }));
vi.mock("@/lib/mode/actions", () => ({ setMode }));
vi.mock("@/lib/wizard/actions", () => ({ reprice, validatePostal: vi.fn() }));
vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n}` }));
vi.mock("@/components/motion", () => ({
  Reveal: Object.assign(({ children }: { children: ReactNode }) => <div>{children}</div>, { Group: ({ children }: { children: ReactNode }) => <div>{children}</div> }),
}));

const checkoutProps = vi.hoisted(() => vi.fn());
const gateProps = vi.hoisted(() => vi.fn());
const track = vi.hoisted(() => vi.fn());
vi.mock("@/components/checkout/checkout", () => ({ Checkout: (props: unknown) => { checkoutProps(props); return <div data-testid="checkout" />; } }));
vi.mock("@/components/wizard/identity-gate", () => ({ IdentityGate: (props: unknown) => { gateProps(props); return <div data-testid="gate" />; } }));
vi.mock("@/lib/wizard/track-add-to-cart", () => ({ trackAddToCart: track }));
vi.mock("@foundry/google-analytics/client", () => ({ gtagEvent: vi.fn() }));

const pricing = { lineItems: [{ label: "Meals (2 × $12)", amount: 24 }], adjustments: [], taxLines: [], tiffinCount: 2, perTiffinPrice: 12, subtotal: 24, total: 24, taxTotal: 0 };
const weeks = ["2026-12-06", ...releasedWeeks.map((w) => w.weekStart)].map((weekStart) => ({ weekStart, dishes: releasedWeeks[0]!.dishes }));
const checkoutFixture = {} as NonNullable<HealthFormProps["checkout"]>;

async function toDishes() {
  fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
  for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  return screen.findByRole("heading", { name: "Pick your first week" });
}

describe("HealthForm", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, appliedCoupons: [], paymentMethods: [], coinBalance: null, coinsToEarn: null });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  it("opens on the meals step with the Health look and no Indian parts", () => {
    const { container } = render(<HealthForm {...healthProps()} />);
    expect(screen.getByRole("heading", { name: "Choose your meal" })).toBeInTheDocument();
    expect(screen.getByText("Meals a week")).toBeInTheDocument();
    expect(screen.getByText("How many weeks")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "HealthGrab home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("radiogroup", { name: "Plan type" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Size A/ })).toBeInTheDocument();
    expect(screen.getAllByText("$12 / meal")).toHaveLength(2);
    expect(container.querySelector(".order-flow")).not.toBeNull();
    expect(screen.queryByText(/eating days/i)).toBeNull();
    expect(screen.queryByText(/save/i)).toBeNull();
    expect(screen.queryByText(/add-?ons?|extras/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/bowl/i);
  });

  it("says no Health plan is open and never lists Indian plans", () => {
    const catalog = { ...healthCatalog(), plans: [] };
    render(<HealthForm {...healthProps({ catalog })} />);
    expect(screen.getByText("No Health plans are open right now")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /see indian plans/i })).toHaveAttribute("href", "/subscribe?mode=tiffin");
    expect(screen.queryByText(/thali/i)).toBeNull();
  });

  it("shows a plan row only when there is more than one plan", () => {
    const one = render(<HealthForm {...healthProps()} />);
    expect(screen.queryByRole("radiogroup", { name: "Plan" })).toBeNull();
    one.unmount();
    const base = healthCatalog();
    const catalog = { ...base, plans: [...base.plans, { ...base.plans[0]!, key: "healthy_lean", name: "Lean plan" }], mealSizes: [...base.mealSizes, { ...base.mealSizes[0]!, publicId: "msz_lean", planKey: "healthy_lean" }] };
    render(<HealthForm {...healthProps({ catalog })} />);
    expect(screen.getByRole("radiogroup", { name: "Plan" })).toBeInTheDocument();
  });

  it("shows free delivery under the steps only when the charge is 0", () => {
    const paid = render(<HealthForm {...healthProps({ freeDelivery: false })} />);
    expect(screen.queryByText("Free delivery")).toBeNull();
    paid.unmount();
    render(<HealthForm {...healthProps({ freeDelivery: true })} />);
    expect(screen.getByText("Free delivery")).toBeInTheDocument();
  });

  it("switching to Indian keeps the postal check and codes, and drops the meal cart", async () => {
    sessionStorage.setItem(WIZARD_POSTAL_KEY, JSON.stringify({ postal: "M5V" }));
    sessionStorage.setItem(QUOTE_CODES_KEY, JSON.stringify(["EXTRA5"]));
    sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify({ ...initialSelections, planKey: "healthy", mealSizeId: "msz_a" }));
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Indian" }));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(setMode).toHaveBeenCalledWith("tiffin");
    expect(sessionStorage.getItem(WIZARD_POSTAL_KEY)).toBe(JSON.stringify({ postal: "M5V" }));
    expect(sessionStorage.getItem(QUOTE_CODES_KEY)).toBe(JSON.stringify(["EXTRA5"]));
    expect(sessionStorage.getItem(WIZARD_STORAGE_KEY)).toBeNull();
  });

  it("with ?mode=healthy in the URL the switch navigates to the other mode's URL, not a refresh", async () => {
    window.history.pushState({}, "", "/subscribe?mode=healthy");
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Indian" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/subscribe?mode=tiffin"));
    expect(refresh).not.toHaveBeenCalled();
    window.history.pushState({}, "", "/");
  });

  it("uses the page's own path, so /me/renew stays on /me/renew", async () => {
    window.history.pushState({}, "", "/me/renew");
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Indian" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/me/renew?mode=tiffin"));
    window.history.pushState({}, "", "/");
  });

  it("picking the mode already shown keeps the saved cart and does not navigate", () => {
    sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify({ ...initialSelections, planKey: "healthy", mealSizeId: "msz_a" }));
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Health" }));
    expect(sessionStorage.getItem(WIZARD_STORAGE_KEY)).not.toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("hides the mode switch with a single mode", () => {
    render(<HealthForm {...healthProps({ modes: [{ mode: "healthy", label: "Health" }] })} />);
    expect(screen.queryByRole("radiogroup", { name: "Plan type" })).toBeNull();
  });

  it("walks meals then delivery with one option stated as text", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    expect(screen.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "When should we deliver?" })).toBeInTheDocument();
    expect(screen.getByText("We deliver on Sunday")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Sunday only/ })).toBeNull();
    expect(screen.getByText(/Sun, Dec 13.*2 meals/)).toBeInTheDocument();
  });

  it("starts after a running plan and says why", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), startBound: "2026-12-20", lastTiffin: "2026-12-19" })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText(/Your current plan runs to Dec 19/)).toBeInTheDocument();
    expect(screen.getByText(/Sun, Dec 20.*2 meals/)).toBeInTheDocument();
  });

  it("splits a two-day option and re-lists the deliveries", async () => {
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Sunday and Wednesday/ }));
    expect(screen.getByText(/Wed, Dec 9.*3 meals/)).toBeInTheDocument();
    expect(screen.getByText(/Sun, Dec 13.*4 meals/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Decrease Sunday meals" }));
    expect(screen.getByText(/Sun, Dec 13.*3 meals/)).toBeInTheDocument();
    expect(screen.getByText(/Wed, Dec 9.*4 meals/)).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Split each week" })).getByText("Wednesday")).toBeInTheDocument();
  });

  it("shows the price and an inline retry when pricing fails", async () => {
    reprice.mockRejectedValueOnce(new Error("down"));
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/price/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("2 meals · $24")).toBeInTheDocument();
  });

  it("leaves out the dishes step with no released week", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), checkout: checkoutFixture })} />);
    expect(screen.getByText("Schedule")).toBeInTheDocument();
    expect(screen.queryByText("Dishes")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("button", { name: "Continue to checkout" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("hands checkout a meal cart", async () => {
    const { container } = render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, checkout: checkoutFixture })} />);
    await toDishes();
    expect(screen.getByText("Wednesday, Dec 9 - 3 meals")).toBeInTheDocument();
    const up = screen.getAllByRole("button", { name: "Increase Dish one" })[0]!;
    fireEvent.click(up);
    fireEvent.click(up);
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    expect(await screen.findByTestId("checkout")).toBeInTheDocument();
    const { handoff } = checkoutProps.mock.lastCall![0] as { handoff: { selections: Record<string, unknown>; planSteps: string[] } };
    expect(handoff.selections).toMatchObject({ unitsPerDelivery: [3, 4], eatingDays: [], dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }] });
    expect(handoff.selections.addonSelections ?? []).toEqual([]);
    expect(handoff.planSteps).toEqual(["Meals", "Schedule", "Dishes"]);
    expect(container.querySelector(".order-flow [data-testid='checkout']")).not.toBeNull();
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ planKey: "healthy", total: 24 }));
  });

  it("omits dishPicks when none are chosen, and skipping clears them", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, checkout: checkoutFixture })} />);
    await toDishes();
    fireEvent.click(screen.getAllByRole("button", { name: "Increase Dish one" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Skip, choose later" }));
    expect(await screen.findByTestId("checkout")).toBeInTheDocument();
    const { handoff } = checkoutProps.mock.lastCall![0] as { handoff: { selections: object } };
    expect("dishPicks" in handoff.selections).toBe(false);
  });

  it("goes back to the last step from checkout", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, checkout: checkoutFixture })} />);
    await toDishes();
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await screen.findByTestId("checkout");
    (checkoutProps.mock.lastCall![0] as { handoff: { onEditPlan: () => void } }).handoff.onEditPlan();
    expect(await screen.findByRole("heading", { name: "Pick your first week" })).toBeInTheDocument();
  });

  it("asks for the email when signed out and keeps the cart and dish names for checkout", async () => {
    const signIn = { googleClientId: null, oauthError: null, referralCode: "" };
    const { container } = render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, signIn })} />);
    await toDishes();
    fireEvent.click(screen.getAllByRole("button", { name: "Increase Dish one" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    expect(await screen.findByTestId("gate")).toBeInTheDocument();
    expect(gateProps).toHaveBeenCalledWith(expect.objectContaining({ next: "/checkout" }));
    expect(container.querySelector(".order-flow [data-testid='gate']")).not.toBeNull();
    expect(JSON.parse(sessionStorage.getItem(WIZARD_STORAGE_KEY)!).dishPicks).toEqual([{ delivery: 0, dishId: "d1", quantity: 1 }]);
    expect(JSON.parse(sessionStorage.getItem("tiffin.wizard.dishNames")!)).toMatchObject({ d1: "Dish one", d2: "Dish two" });
    expect(screen.getByText("Your plan")).toBeInTheDocument();
  });

  it("names no tiffin or bowl in its price summary", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Price details" }));
    expect(await screen.findAllByText("Meals (2 × $12)")).not.toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/your tiffin|tiffin receipt|bowl/i);
  });
});

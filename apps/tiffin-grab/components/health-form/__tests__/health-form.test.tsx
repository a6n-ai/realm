// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelWash } from "@/components/customer/shell/mode-wash";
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

const NEXT = /^(Schedule|Start)\b/;
const next = () => fireEvent.click(screen.getByRole("button", { name: NEXT }));
const meals = (name = "Meals a week") => within(screen.getByRole("group", { name }));
const toSchedule = async () => { next(); await screen.findByRole("heading", { name: "Punch your plan" }); };
const toStart = async () => { await toSchedule(); next(); await screen.findByRole("heading", { name: "First drop" }); };
// A step without an icon shows its number in the dot, ahead of the label.
const steps = () => within(screen.getByRole("navigation", { name: "Progress" })).getAllByRole("tab", { hidden: true });
const label = (b?: HTMLElement) => b?.textContent?.replace(/^\d/, "");
const barLabels = () => steps().map(label);
const FIVE = ["Meals", "Schedule", "Start", "Delivery", "Payment"];
const current = () => label(steps().find((b) => b.getAttribute("aria-current") === "step"));

/** Start with dishes on it: the weeks must be released. */
async function toDishes() {
  fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
  await toStart();
}

/** One size and one delivery option: both picked for the customer, so nothing is theirs yet. */
function oneChoice() {
  const catalog = healthCatalog({ frequencies: [SUN] });
  catalog.mealSizes = [catalog.mealSizes[0]!];
  return catalog;
}

describe("HealthForm", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, appliedCoupons: [], paymentMethods: [], coinBalance: null, coinsToEarn: null });
  });
  afterEach(() => { cleanup(); cancelWash(); vi.clearAllMocks(); sessionStorage.clear(); });

  it("opens on the meals step with the Health look and no Indian parts", () => {
    const { container } = render(<HealthForm {...healthProps()} />);
    expect(screen.getByRole("heading", { name: "Fill your fridge" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Meals a week" })).toBeInTheDocument();
    expect(screen.queryByText("How many weeks")).toBeNull();
    expect(screen.getByLabelText("Check your area")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "HealthGrab home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("switch", { name: "Health" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /Size A/ })).toBeInTheDocument();
    expect(screen.getAllByText("a meal")).toHaveLength(2);
    expect(screen.getAllByText("$12")).toHaveLength(2);
    expect(container.querySelector(".order-flow")).not.toBeNull();
    expect(screen.queryByText(/eating days/i)).toBeNull();
    expect(screen.queryByText(/save/i)).toBeNull();
    expect(screen.queryByText(/add-?ons?|extras/i)).toBeNull();
    expect(document.body.textContent!.replace("by TiffinGrab", "")).not.toMatch(/tiffin|bowl/i);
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
    fireEvent.click(screen.getByRole("switch", { name: "Health" }));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(setMode).toHaveBeenCalledWith("tiffin");
    expect(sessionStorage.getItem(WIZARD_POSTAL_KEY)).toBe(JSON.stringify({ postal: "M5V" }));
    expect(sessionStorage.getItem(QUOTE_CODES_KEY)).toBe(JSON.stringify(["EXTRA5"]));
    expect(sessionStorage.getItem(WIZARD_STORAGE_KEY)).toBeNull();
  });

  it("with ?mode=healthy in the URL the switch navigates to the other mode's URL, not a refresh", async () => {
    window.history.pushState({}, "", "/subscribe?mode=healthy");
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("switch", { name: "Health" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/subscribe?mode=tiffin"));
    expect(refresh).not.toHaveBeenCalled();
    window.history.pushState({}, "", "/");
  });

  it("uses the page's own path, so /me/renew stays on /me/renew", async () => {
    window.history.pushState({}, "", "/me/renew");
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("switch", { name: "Health" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/me/renew?mode=tiffin"));
    window.history.pushState({}, "", "/");
  });

  it("the switch sits in the top bar", () => {
    render(<HealthForm {...healthProps()} />);
    expect(within(screen.getByRole("banner")).getByRole("switch", { name: "Health" })).toBeInTheDocument();
  });

  it("an untouched cart switches without asking, auto-picked size included", () => {
    render(<HealthForm {...healthProps({ catalog: oneChoice() })} />);
    fireEvent.click(screen.getByRole("switch", { name: "Health" }));
    expect(setMode).toHaveBeenCalledWith("tiffin");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a dish choice makes it ask, when it is the only thing the customer chose", async () => {
    render(<HealthForm {...healthProps({ catalog: oneChoice(), weeks })} />);
    await toStart();
    fireEvent.click((await screen.findAllByRole("button", { name: "Add Dish one" }))[0]!);
    fireEvent.click(screen.getByRole("switch", { name: "Health" }));
    expect(screen.getByRole("dialog", { name: "Switch to Indian plans?" })).toBeInTheDocument();
    expect(setMode).not.toHaveBeenCalled();
  });

  it("hides the mode switch with a single mode", () => {
    render(<HealthForm {...healthProps({ modes: [{ mode: "healthy", label: "Health" }] })} />);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("takes the Indian steps: Meals, then Schedule, then Start", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    expect(barLabels()).toEqual(FIVE);
    expect(current()).toBe("Meals");
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    await toSchedule();
    expect(current()).toBe("Schedule");
    expect(screen.getByText("How many weeks")).toBeInTheDocument();
    expect(screen.getByText("We deliver on Sunday")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Sunday only/ })).toBeNull();
    next();
    await screen.findByRole("heading", { name: "First drop" });
    expect(current()).toBe("Start");
    expect(screen.getByText(/Sun, Dec 13.*4 meals/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: NEXT })).toBeNull();
  });

  it("keeps the bar on Start with the dishes on it", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks })} />);
    await toDishes();
    expect(barLabels()).toEqual(FIVE);
    expect(current()).toBe("Start");
  });

  it("a trial skips Schedule, as the Indian trial does", async () => {
    render(<HealthForm {...healthProps({ catalog: sizes("msz_a", "msz_trial"), trial: openTrial })} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Try a trial first" }));
    expect(barLabels()).toEqual(["Meals", "Start", "Delivery", "Payment"]);
    next();
    await screen.findByRole("heading", { name: "First drop" });
    expect(screen.getByText("We deliver on Sunday")).toBeInTheDocument();
  });

  it("shows the page's offers on the first step only", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), intro: <p>Friend gift</p> })} />);
    expect(screen.getByText("Friend gift")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    await toSchedule();
    expect(screen.queryByText("Friend gift")).toBeNull();
    expect(screen.queryByLabelText("Check your area")).toBeNull();
  });

  const sizes = (...ids: string[]) => {
    const base = healthCatalog({ frequencies: [SUN], trial: true });
    return { ...base, mealSizes: base.mealSizes.filter((m) => ids.includes(m.publicId)) };
  };
  const openTrial = { minMeals: 2, maxMeals: 5, weekdays: ["sun" as const] };

  it("one regular size is a line with its price and needs no tap", () => {
    render(<HealthForm {...healthProps({ catalog: sizes("msz_a") })} />);
    expect(screen.queryByRole("radiogroup", { name: "Meal size" })).toBeNull();
    const line = within(screen.getByRole("group", { name: "Meal size" }));
    expect(line.getByText("Size A")).toBeInTheDocument();
    expect(line.getByText("400 to 500 kcal")).toBeInTheDocument();
    expect(line.getByText("$12")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: NEXT })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("switching to a plan with one size picks that size", () => {
    const base = healthCatalog({ frequencies: [SUN] });
    const catalog = { ...base, plans: [...base.plans, { ...base.plans[0]!, key: "healthy_lean", name: "Lean plan" }], mealSizes: [...base.mealSizes, { ...base.mealSizes[0]!, publicId: "msz_lean", name: "Lean size", planKey: "healthy_lean" }] };
    render(<HealthForm {...healthProps({ catalog })} />);
    fireEvent.click(screen.getByRole("radio", { name: "Lean" }));
    expect(within(screen.getByRole("group", { name: "Meal size" })).getByText("Lean size")).toBeInTheDocument();
    expect(screen.queryByText("Pick a meal size to see your price.")).toBeNull();
  });

  it("a quoted custom size is listed and picked, never hidden behind the one public size", () => {
    const base = sizes("msz_a", "msz_trial");
    const catalog = { ...base, mealSizes: [...base.mealSizes, { ...base.mealSizes[0]!, publicId: "msz_custom", key: "msz_custom", name: "Quoted size", custom: true }] };
    render(<HealthForm {...healthProps({ catalog, trial: openTrial, initial: { ...initialSelections, planKey: "healthy", mealSizeId: "msz_custom" } })} />);
    expect(screen.getAllByText(/Quoted size/).length).toBeGreaterThan(0);
    const list = within(screen.getByRole("radiogroup", { name: "Meal size" }));
    expect(list.getByRole("radio", { name: /Quoted size/ })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Try a trial first" })).toBeNull();
  });

  it("a trial size is a choice under the line", () => {
    render(<HealthForm {...healthProps({ catalog: sizes("msz_a", "msz_trial"), trial: openTrial })} />);
    const choice = screen.getByRole("checkbox", { name: "Try a trial first" });
    fireEvent.click(choice);
    expect(screen.getByRole("group", { name: "Trial meals" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Meal size" })).getByText("Trial size")).toBeInTheDocument();
    fireEvent.click(choice);
    expect(screen.getByRole("group", { name: "Meals a week" })).toBeInTheDocument();
  });

  it("hides the trial choice when trial meals are not open", () => {
    render(<HealthForm {...healthProps({ catalog: sizes("msz_a", "msz_trial") })} />);
    expect(screen.queryByRole("checkbox", { name: "Try a trial first" })).toBeNull();
    expect(within(screen.getByRole("group", { name: "Meal size" })).getByText("Size A")).toBeInTheDocument();
  });

  it("a cart on a closed trial size can still leave it", () => {
    render(<HealthForm {...healthProps({ catalog: sizes("msz_a", "msz_trial"), initial: { ...initialSelections, planKey: "healthy", mealSizeId: "msz_trial" } })} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Try a trial first" }));
    expect(screen.getByRole("group", { name: "Meals a week" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Try a trial first" })).toBeNull();
  });

  it("quick picks and the stepper set the same number", () => {
    render(<HealthForm {...healthProps()} />);
    const picks = within(screen.getByRole("group", { name: "Quick picks" }));
    fireEvent.click(picks.getByRole("button", { name: "8" }));
    const stepper = meals();
    expect(stepper.getByTestId("meal-count")).toHaveTextContent("8");
    expect(picks.getByRole("button", { name: "8" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
    expect(stepper.getByTestId("meal-count")).toHaveTextContent("9");
    expect(picks.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("heads the delivery options", async () => {
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    await toSchedule();
    expect(screen.getByRole("heading", { name: "Delivery days" })).toBeInTheDocument();
  });

  it("starts after a running plan and says why", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), startBound: "2026-12-20", lastTiffin: "2026-12-19" })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    await toStart();
    expect(screen.getByText(/Your current plan runs to Dec 19/)).toBeInTheDocument();
    expect(screen.getByText(/Sun, Dec 20.*4 meals/)).toBeInTheDocument();
  });

  it("splits a two-day option and re-lists the deliveries", async () => {
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
    await toSchedule();
    fireEvent.click(screen.getByRole("radio", { name: /Sunday and Wednesday/ }));
    expect(within(screen.getByRole("group", { name: "Split each week" })).getByText("Wednesday")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Decrease Sunday meals" }));
    next();
    await screen.findByRole("heading", { name: "First drop" });
    expect(screen.getByText(/Sun, Dec 13.*3 meals/)).toBeInTheDocument();
    expect(screen.getByText(/Wed, Dec 9.*4 meals/)).toBeInTheDocument();
  });

  it("shows the price and an inline retry when pricing fails", async () => {
    reprice.mockRejectedValueOnce(new Error("down"));
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/price/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("2 meals · $24")).toBeInTheDocument();
  });

  it("ends on the date with no released week", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), checkout: checkoutFixture })} />);
    fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));
    await toStart();
    expect(screen.queryByRole("tablist", { name: "Delivery" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip, choose later" })).toBeNull();
    expect(screen.getByRole("button", { name: "Continue to checkout" })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("button", { name: NEXT })).toBeNull();
  });

  it("hands checkout a meal cart", async () => {
    const { container } = render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, checkout: checkoutFixture })} />);
    await toDishes();
    expect(screen.getByRole("tab", { name: "Wed, Dec 9 · 0 of 3 meals" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Dish one" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase Dish one" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    expect(await screen.findByTestId("checkout")).toBeInTheDocument();
    const { handoff } = checkoutProps.mock.lastCall![0] as { handoff: { selections: Record<string, unknown>; planSteps: string[] } };
    expect(handoff.selections).toMatchObject({ unitsPerDelivery: [3, 4], eatingDays: [], dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }] });
    expect(handoff.selections.addonSelections ?? []).toEqual([]);
    expect(handoff.planSteps).toEqual(["Meals", "Schedule", "Start"]);
    expect(container.querySelector(".order-flow [data-testid='checkout']")).not.toBeNull();
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ planKey: "healthy", total: 24 }));
  });

  it("omits dishPicks when none are chosen, and skipping clears them", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, checkout: checkoutFixture })} />);
    await toDishes();
    fireEvent.click(screen.getByRole("button", { name: "Add Dish one" }));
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
    expect(await screen.findByRole("heading", { name: "First drop" })).toBeInTheDocument();
  });

  it("asks for the email when signed out and keeps the cart and dish names for checkout", async () => {
    const signIn = { googleClientId: null, oauthError: null, referralCode: "" };
    const { container } = render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN_WED] }), weeks, signIn })} />);
    await toDishes();
    fireEvent.click(screen.getByRole("button", { name: "Add Dish one" }));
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
    await toStart();
    fireEvent.click(await screen.findByRole("button", { name: "Price details" }));
    expect(await screen.findAllByText("Meals (2 × $12)")).not.toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/your tiffin|tiffin receipt|bowl/i);
  });
});

describe("the Meals screen", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, appliedCoupons: [], paymentMethods: [], coinBalance: null, coinsToEarn: null });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  const limits = (maxUnitsPerWeek: number, frequencies = [SUN_WED, SUN]) => {
    const base = healthCatalog({ frequencies });
    return { ...base, foodCategories: [{ ...base.foodCategories![0]!, maxUnitsPerWeek }] };
  };
  const shelf = () => screen.getByTestId("fridge-shelf");
  const slots = () => [...shelf().querySelectorAll("button")];
  const filled = () => slots().filter((b) => b.querySelector("img")).length;
  const count = () => screen.getByTestId("meal-count");
  const oneDay = () => healthCatalog({ frequencies: [SUN] });
  const pick = () => fireEvent.click(screen.getByRole("radio", { name: /Size A/ }));

  it.each([[7, [7]], [14, [7, 7]], [20, [7, 7, 6]]])("has a slot for each meal up to %i, in rows of seven", (max, rows) => {
    render(<HealthForm {...healthProps({ catalog: limits(max) })} />);
    expect([...shelf().children].map((r) => r.querySelectorAll("button").length)).toEqual(rows);
  });

  it("drops the shelf when the limit is past four rows", () => {
    render(<HealthForm {...healthProps({ catalog: limits(30) })} />);
    expect(screen.queryByTestId("fridge-shelf")).toBeNull();
    expect(screen.getByRole("button", { name: "Increase meals a week" })).toBeInTheDocument();
  });

  it("fills up to the tapped slot, never below the minimum", () => {
    render(<HealthForm {...healthProps()} />);
    fireEvent.click(slots()[8]!);
    expect(count()).toHaveTextContent("9");
    expect(filled()).toBe(9);
    fireEvent.click(slots()[0]!);
    expect(count()).toHaveTextContent("2");
    expect(filled()).toBe(2);
  });

  it("keeps the split when a tap does not change the count", async () => {
    render(<HealthForm {...healthProps()} />);
    pick();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
    await toSchedule();
    fireEvent.click(screen.getByRole("radio", { name: /Sunday and Wednesday/ }));
    fireEvent.click(screen.getByRole("button", { name: "Decrease Sunday meals" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Fill your fridge" });
    fireEvent.click(slots()[6]!);
    await toStart();
    expect(screen.getByText(/Sun, Dec 13.*3 meals/)).toBeInTheDocument();
  });

  it("is a picture to assistive tech, since the stepper does the same", () => {
    render(<HealthForm {...healthProps()} />);
    expect(shelf().closest("[aria-hidden='true']")).not.toBeNull();
    expect(slots().every((b) => b.tabIndex === -1)).toBe(true);
  });

  it("shows a count that is not a quick pick", () => {
    render(<HealthForm {...healthProps({ initial: { ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun", unitsPerDelivery: [7] } })} />);
    expect(count()).toHaveTextContent("7");
    expect(within(screen.getByRole("group", { name: "Quick picks" })).queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("keeps trial slots inside the trial limits", () => {
    const base = healthCatalog({ frequencies: [SUN], trial: true });
    render(<HealthForm {...healthProps({ catalog: { ...base, mealSizes: base.mealSizes.filter((m) => m.publicId !== "msz_b") }, trial: { minMeals: 2, maxMeals: 5, weekdays: ["sun"] } })} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Try a trial first" }));
    expect(slots()).toHaveLength(5);
    fireEvent.click(slots()[0]!);
    expect(count()).toHaveTextContent("2");
    fireEvent.click(slots()[4]!);
    expect(count()).toHaveTextContent("5");
  });

  it("takes the sticker price from the server quote once it has one", async () => {
    reprice.mockResolvedValue({ pricing: { ...pricing, perTiffinPrice: 11 } });
    render(<HealthForm {...healthProps({ catalog: oneDay() })} />);
    const sizeA = () => within(screen.getByRole("radio", { name: /Size A/ }));
    expect(sizeA().getByText("$12")).toBeInTheDocument();
    pick();
    expect(await sizeA().findByText("$11")).toBeInTheDocument();
    expect(within(screen.getByRole("radio", { name: /Size B/ })).getByText("$12")).toBeInTheDocument();
  });

  it("names the next step and the quoted total on the button, never a figure of its own", async () => {
    render(<HealthForm {...healthProps({ catalog: oneDay() })} />);
    expect(screen.getByRole("button", { name: /^Schedule/ })).toHaveTextContent("4 meals a week");
    pick();
    expect(await screen.findByText("2 meals · $24")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Schedule/ })).toHaveTextContent("2 meals · $24");
  });

  it("drops the old total while a new price is on its way", async () => {
    render(<HealthForm {...healthProps({ catalog: oneDay() })} />);
    pick();
    await screen.findByText("2 meals · $24");
    reprice.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Increase meals a week" }));
    expect(screen.queryByText("2 meals · $24")).toBeNull();
    expect(screen.queryByRole("button", { name: "Price details" })).toBeNull();
  });
});

describe("the Schedule screen and the running receipt", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing: quote, appliedCoupons: [], paymentMethods: [], coinBalance: null, coinsToEarn: null });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  // No figure here follows from another, so a sum done in the client would show.
  const quote = { ...pricing, lineItems: [{ label: "Meals (16 × $12)", amount: 192 }, { label: "Delivery", amount: 7 }], adjustments: [{ label: "Welcome", amount: 5 }], taxLines: [{ name: "HST", ratePct: 13, amount: 3 }], tiffinCount: 16, subtotal: 150, total: 141 };
  const receipt = () => within(screen.getByRole("region", { name: "Receipt" }));
  const calendar = () => screen.getByRole("img", { name: /deliver/i });
  const choose = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
  const open = async (o: Partial<HealthFormProps> = {}) => {
    render(<HealthForm {...healthProps(o)} />);
    choose(/Size A/);
    await toSchedule();
  };
  const durations = (...weeks: number[]) => ({ ...healthCatalog(), durations: weeks.map((n) => ({ publicId: `w${n}`, weeks: n })) });

  it("punches the weeks the catalogue offers and counts the meals", async () => {
    await open({ catalog: durations(1, 4, 12) });
    const ticket = within(screen.getByRole("radiogroup", { name: "How many weeks" }));
    expect(ticket.getAllByRole("radio").map((r) => r.textContent)).toEqual(["1week", "4weeks", "12weeks"]);
    expect(ticket.getByRole("radio", { name: /^1\s*week$/ })).toBeChecked();
    expect(screen.getByText("1 week, 4 meals in all")).toBeInTheDocument();
    fireEvent.click(ticket.getByRole("radio", { name: /^12/ }));
    expect(screen.getByText("12 weeks, 48 meals in all")).toBeInTheDocument();
  });

  it("shows on each delivery card the split it would give", async () => {
    await open();
    expect(screen.getByRole("radio", { name: /Sunday only/ })).toHaveTextContent("4 on Sunday");
    expect(screen.getByRole("radio", { name: /Sunday and Wednesday/ })).toHaveTextContent("2 on Sunday, 2 on Wednesday");
    choose(/Sunday and Wednesday/);
    fireEvent.click(screen.getByRole("button", { name: "Decrease Sunday meals" }));
    expect(screen.getByRole("radio", { name: /Sunday and Wednesday/ })).toHaveTextContent("1 on Sunday, 3 on Wednesday");
    expect(screen.getByRole("radio", { name: /Sunday only/ })).toHaveTextContent("4 on Sunday");
  });

  it("draws a week calendar, Sunday first, and says it in words", async () => {
    await open({ catalog: durations(1, 4, 12) });
    expect(screen.queryByRole("img", { name: /deliver/i })).toBeNull();
    choose(/Sunday and Wednesday/);
    choose(/^4/);
    expect(calendar()).toHaveAccessibleName("Deliveries on Sunday and Wednesday for 4 weeks, 8 deliveries");
    const rows = () => [...calendar().querySelectorAll("[data-week]")];
    expect(rows()).toHaveLength(4);
    expect([...rows()[0]!.querySelectorAll("[data-day]")].map((d) => d.getAttribute("data-day"))).toEqual(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]);
    expect([...rows()[0]!.querySelectorAll("[data-drop]")].map((d) => d.getAttribute("data-day"))).toEqual(["sun", "wed"]);
    fireEvent.click(screen.getByRole("radio", { name: /^12/ }));
    choose(/Sunday only/);
    expect(calendar()).toHaveAccessibleName("Deliveries on Sunday for 12 weeks, 12 deliveries");
    expect(rows()).toHaveLength(12);
  });

  // The server's subtotal is before discounts, so it has to read above them for the lines to add up.
  const expectSubtotalBeforeDiscounts = (region: string) => {
    const text = screen.getByRole("region", { name: region }).textContent;
    expect(text.indexOf("Delivery")).toBeLessThan(text.indexOf("Subtotal"));
    expect(text.indexOf("Subtotal")).toBeLessThan(text.indexOf("Welcome"));
  };

  it("lists the subtotal above the discounts on the plan card too", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    choose(/Size A/);
    expect(await screen.findByText("16 meals in all")).toBeInTheDocument();
    expectSubtotalBeforeDiscounts("Your plan");
  });

  it("prints the server quote's lines and total on Meals and on Schedule, and not on Start", async () => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    choose(/Size A/);
    const printed = async () => {
      expect(await screen.findByText("16 meals in all")).toBeInTheDocument();
      const text = screen.getByRole("region", { name: "Receipt" }).textContent;
      for (const part of ["Meals (16 × $12)", "$192", "Delivery", "$7", "Welcome", "−$5", "Subtotal", "$150", "HST (13%)", "$3", "$141"]) expect(text).toContain(part);
      expectSubtotalBeforeDiscounts("Receipt");
    };
    await printed();
    await toSchedule();
    await printed();
    next();
    await screen.findByRole("heading", { name: "First drop" });
    expect(screen.queryByRole("region", { name: "Receipt" })).toBeNull();
  });

  it("holds the money back until the server has priced the plan", async () => {
    render(<HealthForm {...healthProps()} />);
    choose(/Size A/);
    expect(receipt().getByText("4 meals a week")).toBeInTheDocument();
    expect(receipt().getByText(/price shows here/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Receipt" }).textContent).not.toContain("$");
    await toSchedule();
    reprice.mockReturnValue(new Promise(() => {}));
    choose(/Sunday only/);
    expect(screen.queryByRole("region", { name: "Receipt" })).toBeNull();
  });

  it("drops the receipt for the retry notice when pricing fails", async () => {
    reprice.mockRejectedValue(new Error("down"));
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }) })} />);
    choose(/Size A/);
    expect(await screen.findByRole("alert")).toHaveTextContent(/price/i);
    expect(screen.queryByRole("region", { name: "Receipt" })).toBeNull();
  });
});

describe("the Start screen", () => {
  beforeEach(() => reprice.mockResolvedValue({ pricing }));
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  const choose = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
  const group = () => screen.getByRole("radiogroup", { name: "First delivery" });
  const pages = () => within(group()).getAllByRole("radio").map((r) => r.getAttribute("aria-label"));
  const picked = () => within(group()).getByRole("radio", { checked: true }).getAttribute("aria-label");
  const open = async (o: Partial<HealthFormProps> = {}) => {
    render(<HealthForm {...healthProps({ catalog: healthCatalog({ frequencies: [SUN] }), ...o })} />);
    choose(/Size A/);
    await toStart();
  };

  it("tears off a page for each date the plan can start on, the earliest picked", async () => {
    await open({ holidayDates: ["2026-12-20"] });
    expect(pages()).toEqual(["Sunday, Dec 13", "Sunday, Dec 27", "Sunday, Jan 3", "Sunday, Jan 10", "Sunday, Jan 17", "Sunday, Jan 24", "Sunday, Jan 31"]);
    expect(picked()).toBe("Sunday, Dec 13");
  });

  it("starts the pages after a running plan", async () => {
    await open({ startBound: "2026-12-20", lastTiffin: "2026-12-19" });
    expect(pages()[0]).toBe("Sunday, Dec 20");
  });

  it("offers the trial's weekdays for a trial", async () => {
    const catalog = healthCatalog({ frequencies: [SUN], trial: true });
    catalog.mealSizes = catalog.mealSizes.filter((m) => m.publicId !== "msz_b");
    render(<HealthForm {...healthProps({ catalog, trial: { minMeals: 2, maxMeals: 6, weekdays: ["fri"] } })} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Try a trial first" }));
    next();
    await screen.findByRole("heading", { name: "First drop" });
    expect(pages().every((n) => n!.startsWith("Friday, "))).toBe(true);
  });

  it("moves the deliveries to the page that is tapped", async () => {
    await open();
    choose(/Sunday, Dec 27/);
    expect(picked()).toBe("Sunday, Dec 27");
    expect(screen.getByText(/Sun, Dec 27.*4 meals/)).toBeInTheDocument();
  });

  it("reaches a later date through More dates and keeps it as a picked page", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "More dates" }));
    const dialog = within(await screen.findByRole("dialog"));
    for (let i = 0; i < 3; i++) fireEvent.click(dialog.getByRole("button", { name: "Next month" }));
    fireEvent.click(await dialog.findByRole("button", { name: /March 7/ }));
    expect(picked()).toBe("Sunday, Mar 7");
    expect(pages()).toHaveLength(8);
  });

  it("shows the dishes on the same screen once the week's menu is released", async () => {
    await open({ weeks });
    expect(screen.getByRole("heading", { name: "First drop" })).toBeInTheDocument();
    expect(screen.getByText("and what goes in it")).toBeInTheDocument();
    expect(group()).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Sun, Dec 13 · 0 of 4 meals" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to checkout" })).toBeInTheDocument();
  });

  it("drops the dishes and their picks when the date moves past the released menu", async () => {
    await open({ weeks: releasedWeeks.slice(0, 1), checkout: checkoutFixture });
    fireEvent.click(screen.getByRole("button", { name: "Add Dish one" }));
    // Four weeks from Jan 10 reach no released week.
    choose(/Sunday, Jan 10/);
    expect(screen.queryByRole("tablist", { name: "Delivery" })).toBeNull();
    expect(screen.queryByText("and what goes in it")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await screen.findByTestId("checkout");
    const { handoff } = checkoutProps.mock.lastCall![0] as { handoff: { selections: object } };
    expect("dishPicks" in handoff.selections).toBe(false);
  });
});

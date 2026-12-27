// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalogForCategory, categoryRules } from "@/lib/catalog/category-rules";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { initialSelections } from "@/lib/wizard/selections";
import { wizardSession } from "@/lib/wizard/session";
import { PlanBuilder } from "../plan-builder";

vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n}` }));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: vi.fn(), payCheckout: vi.fn() }));
vi.mock("@/lib/wizard/actions", () => ({ reprice: vi.fn(), validatePostal: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }), usePathname: () => "/subscribe", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/wizard/use-reprice", () => ({ useReprice: () => undefined }));
vi.mock("@/components/wizard/delivery-check", () => ({ DeliveryCheck: () => null }));

const plan = (key: string, name: string, o: object = {}) => ({ key, publicId: key, name, description: null, planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["sabzi"], allowedStartDays: [], ...o });
const size = (publicId: string, name: string, planKey: string, o: object = {}) => ({
  publicId, key: publicId, name, description: null, planKey, tier: "medium", components: [], items: [{ name: "x", category: "sabzi", tuAmount: 1, planKey, maxTuAmount: null, portion: null }],
  kcalMin: 0, kcalMax: 0, proteinG: null, carbsG: null, fatG: null, basePrice: 12, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: true, allowedDays: null, mealStyle: "tiffins", ...o,
});
const style = (key: string, name: string) => ({ key, name, description: null, icon: null });
const bowl = { mealStyle: "bowls", foodCategory: "bowls", offeredSlots: ["bowls"] };
const catalog = {
  foodCategories: [
    { key: "tiffin", name: "Indian", template: "tiffin", ordering: "days", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
    { key: "bowls", name: "Bowls", template: "tiffin", ordering: "quantity", minUnitsPerWeek: 3, maxUnitsPerWeek: 6, baseDeliveryCharge: null, mealStyle: "bowls" },
  ],
  mealStyles: [style("tiffins", "Tiffins"), style("bowls", "Bowls")],
  plans: [plan("veg", "Veg"), plan("nonveg", "Non-Veg"), plan("bowls_veg", "Veg Bowls", { ...bowl, dietPlanKey: "veg" }), plan("health", "Health plan", { planType: "healthy", foodCategory: "healthy" })],
  mealSizes: [size("maharaja", "The Maharaja", "veg"), size("nv", "The Nawab", "nonveg"), size("vb", "Veg Bowls", "bowls_veg", { mealStyle: "bowls", ownDelivery: true })],
  frequencies: [
    { publicId: "f1", key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin" },
    { publicId: "f2", key: "style_bowls_bowls", name: "Bowls: Sun", daysPerWeek: 1, weekdays: ["sun"], foodCategory: "bowls", mealStyle: "bowls" },
  ],
  durations: [{ publicId: "w4", weeks: 4 }], zones: [], timezone: "America/Toronto",
} as unknown as ClientCatalogSnapshot;
const sections = [{ client: catalogForCategory(catalog as never, "bowls") as unknown as ClientCatalogSnapshot, category: "bowls", rules: categoryRules(catalog, "bowls"), trial: null, weeks: [], today: new Date("2026-12-28T00:00:00Z"), holidayDates: [] }];
const show = (o: object = {}) => render(<PlanBuilder catalog={catalog} closeHref="/" initialPlanType="tiffin" sections={sections} {...o} />);
const radio = (name: string | RegExp) => screen.getByRole("radio", { name });

beforeEach(() => { sessionStorage.clear(); window.scrollTo = vi.fn() as never; });
afterEach(cleanup);

describe("PlanBuilder", () => {
  it("opens on the size cards, never listing a section's plan as a diet", () => {
    show();
    expect(screen.getAllByText("The Maharaja").length).toBeGreaterThan(0);
    expect(screen.queryByRole("radio", { name: "Veg Bowls" })).toBeNull();
    expect(radio("Tiffins").getAttribute("aria-checked")).toBe("true");
  });

  it("Bowls asks how many a week within the section's limits, and Tiffins goes back to the cards", () => {
    show();
    fireEvent.click(radio("Bowls"));
    expect(screen.getByTestId("meal-count").textContent).toMatch(/bowls a week/);
    expect(["3", "4", "5", "6"].every((n) => radio(n))).toBe(true);
    expect(screen.queryByRole("radio", { name: "7" })).toBeNull();
    expect(screen.queryByText("The Maharaja")).toBeNull();
    expect(radio("Veg").getAttribute("aria-checked")).toBe("true");
    expect([...screen.getByRole("radiogroup", { name: "Diet" }).querySelectorAll("[role=radio]")].map((x) => x.textContent)).toEqual(["Veg", "Non-Veg"]);
    expect(document.body.textContent).not.toMatch(/HealthGrab|Fill your fridge|\bmeals a week/);
    fireEvent.click(radio("Tiffins"));
    expect(screen.getAllByText("The Maharaja").length).toBeGreaterThan(0);
  });

  it("a diet the section does not sell shows that diet's cards, without a Bowls button", () => {
    show();
    fireEvent.click(radio("Bowls"));
    fireEvent.click(radio("Non-Veg"));
    expect(screen.getAllByText("The Nawab").length).toBeGreaterThan(0);
    expect(screen.queryByRole("radio", { name: "Bowls" })).toBeNull();
  });

  it("a link or a saved plan opens the section it names", () => {
    show({ initialStyle: "bowls" });
    expect(screen.getByTestId("meal-count")).toBeTruthy();
    cleanup();
    wizardSession.saveHandoff({ selections: { ...initialSelections, planKey: "bowls_veg", mealSizeId: "vb", frequencyKey: "style_bowls_bowls", unitsPerDelivery: [5] }, origin: "subscribe", planSteps: [], codes: [] });
    show();
    expect(screen.getByTestId("meal-count").textContent).toBe("5 bowls a week");
  });

  it("with no section on sale the page is the wizard as before", () => {
    show({ sections: [] });
    expect(screen.queryByRole("radio", { name: "Bowls" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Tiffins" })).toBeNull();
  });
});

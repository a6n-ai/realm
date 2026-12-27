// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StepBaseline } from "../steps/step-baseline";
import { StepBundle } from "../steps/step-bundle";
import { bundleDeal } from "../best-deal-state";
import type { ClientCatalogSnapshot, ClientMealSizeView } from "@/lib/catalog/types";
import { initialSelections, reconcileSelections, scheduleError, selectableFrequencies, type WizardSelections } from "@/lib/wizard/selections";

vi.mock("@/components/app-currency", () => ({ useAppCurrency: () => "CAD", useFormatMoney: () => (n: number) => `$${n.toFixed(2)}` }));

afterEach(cleanup);

const meal = (key: string, planKey: string, mealStyle?: string, over: Partial<ClientMealSizeView> = {}): ClientMealSizeView => ({
  publicId: key, key, name: key, description: null, planKey, mealStyle, tier: "budget", components: [], items: [], kcalMin: 0, kcalMax: 0, proteinG: null, carbsG: null, fatG: null,
  basePrice: 10, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: true, ...over,
});
const plan = (key: string, name: string) => ({ publicId: key, key, name, description: null, planType: "tiffin" as const, foodCategory: "tiffin", offeredSlots: [], allowedStartDays: [] });
const style = (key: string, name: string) => ({ key, name, description: null, icon: null });
const catalog: ClientCatalogSnapshot = {
  plans: [plan("veg", "Veg"), plan("nv", "Non-Veg")],
  mealStyles: [style("tiffins", "Tiffins"), style("bowls", "Bowls"), style("paranthas", "Paranthas")],
  mealSizes: [meal("thali", "veg"), meal("rajma bowl", "veg", "bowls"), meal("aloo parantha", "veg", "paranthas"), meal("nv thali", "nv"), meal("chicken bowl", "nv", "bowls")],
  frequencies: [], durations: [], zones: [],
};

function Page({ initial = {}, initialStyle, from = catalog }: { initial?: Partial<WizardSelections>; initialStyle?: string; from?: ClientCatalogSnapshot }) {
  const [s, setS] = useState<WizardSelections>({ ...initialSelections, planKey: "veg", ...initial });
  const set = (p: Partial<WizardSelections>) => setS((x) => ({ ...x, ...p }));
  return (
    <>
      <StepBaseline compact catalog={from} selections={s} set={set} />
      <StepBundle catalog={from} selections={s} set={set} initialStyle={initialStyle} />
      <output>{s.mealSizeId || "none"}</output>
    </>
  );
}
const radio = (name: string) => screen.getByRole("radio", { name });

describe("meal styles under the diet", () => {
  it("shows one style's sizes and clears the picked size on a change", () => {
    render(<Page initial={{ mealSizeId: "thali" }} />);
    expect(radio("Tiffins")).toBeChecked();
    expect(screen.queryByText("rajma bowl")).toBeNull();
    fireEvent.click(radio("Bowls"));
    expect(screen.getByText("rajma bowl")).toBeInTheDocument();
    expect(screen.queryByText("thali")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("none");
  });

  it("keeps the style across diets, offers only what the diet has, and falls back to the first", () => {
    render(<Page />);
    fireEvent.click(radio("Bowls"));
    fireEvent.click(radio("Non-Veg"));
    expect(radio("Bowls")).toBeChecked();
    expect(screen.getByText("chicken bowl")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Paranthas" })).toBeNull();
    fireEvent.click(radio("Veg"));
    fireEvent.click(radio("Paranthas"));
    fireEvent.click(radio("Non-Veg"));
    expect(radio("Tiffins")).toBeChecked();
  });

  it("opens on the picked size's style, or the link's", () => {
    const { unmount } = render(<Page initial={{ mealSizeId: "rajma bowl" }} />);
    expect(radio("Bowls")).toBeChecked();
    unmount();
    render(<Page initialStyle="paranthas" />);
    expect(radio("Paranthas")).toBeChecked();
  });

  it("stays hidden with one style, and on a catalog without styles", () => {
    const { unmount } = render(<Page from={{ ...catalog, mealSizes: [meal("thali", "veg")] }} />);
    expect(screen.queryByRole("radiogroup", { name: "Meal style" })).toBeNull();
    unmount();
    render(<Page from={{ ...catalog, mealStyles: undefined }} />);
    expect(screen.queryByRole("radiogroup", { name: "Meal style" })).toBeNull();
    expect(screen.getByText("rajma bowl")).toBeInTheDocument();
  });

  it("recommends a deal only within the picked style", () => {
    const off = { discountType: "percent" as const, discountValue: 20 };
    const from = { ...catalog, mealSizes: [...catalog.mealSizes, meal("deal thali", "veg", undefined, off)] };
    const at = (mealSizeId: string) => bundleDeal(from, { ...initialSelections, planKey: "veg", mealSizeId }).state;
    expect(at("rajma bowl")).toBe("none");
    expect(at("thali")).toBe("recommend");
  });

  it("offers a bowl only its own Sunday option, and a tiffin only the shared ones", () => {
    const freq = (key: string, weekdays: string[], mealStyle: string | null) => ({ publicId: key, key, name: key, daysPerWeek: weekdays.length, weekdays, foodCategory: "tiffin", mealStyle });
    const from: ClientCatalogSnapshot = {
      ...catalog,
      frequencies: [freq("5_day", ["mon", "tue", "wed", "thu", "fri"], null), freq("sunday", ["sun"], "bowls")],
      mealSizes: [meal("thali", "veg"), meal("rajma bowl", "veg", "bowls", { ownDelivery: true })],
    };
    const cart = (mealSizeId: string, frequencyKey = ""): WizardSelections => ({ ...initialSelections, planKey: "veg", mealSizeId, frequencyKey, eatingDays: ["mon", "tue", "wed"] });
    expect(selectableFrequencies(from, cart("rajma bowl")).map((f) => f.key)).toEqual(["sunday"]);
    expect(selectableFrequencies(from, cart("thali")).map((f) => f.key)).toEqual(["5_day"]);
    expect(scheduleError(from, cart("rajma bowl", "sunday"))).toBeNull();
    expect(scheduleError(from, cart("rajma bowl", "5_day"))).toBe("Choose a delivery frequency");
    // An older bowl plan on weekdays renews onto the Sunday option.
    expect(reconcileSelections(from, cart("rajma bowl", "5_day")).frequencyKey).toBe("");
  });
});

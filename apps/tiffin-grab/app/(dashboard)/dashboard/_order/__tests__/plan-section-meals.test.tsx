// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppCurrencyProvider } from "@/components/app-currency";
import type { Catalog } from "../order-draft";
import { PlanSection, type Draft } from "../order-sections";

beforeAll(() => {
  HTMLElement.prototype.showPopover = function () {};
  HTMLElement.prototype.hidePopover = function () {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.checkVisibility = () => true;
});

afterEach(cleanup);

const rules = { key: "healthy", ordering: "quantity", weekStartDay: "mon", limits: { min: 2, max: 14 } };
const wedSun = { key: "ws", name: "Wed and Sun", foodCategory: "healthy", weekdays: ["wed", "sun"], savePct: 5 };
const sunOnly = { key: "s", name: "Sunday", foodCategory: "healthy", weekdays: ["sun"] };

const catalog = {
  timezone: "America/Toronto",
  foodCategories: [rules],
  plans: [{ key: "healthy", name: "Healthy", foodCategory: "healthy" }],
  mealSizes: [
    { id: "m2", name: "Regular", diet: "healthy" },
    { id: "m3", name: "Regular", diet: "healthy", trial: true },
  ],
  frequencies: [wedSun, sunOnly],
  durations: [{ weeks: 4, savePct: 3, savePctByCategory: { healthy: 10, tiffin: 5 } }],
} as unknown as Catalog;

function Harness({ over = {} }: { over?: Record<string, unknown> }) {
  const form = useForm({ defaultValues: { durationWeeks: 4, startDate: "" } });
  const frequencies = (over.deliveryFrequencies as (typeof wedSun)[] | undefined) ?? [wedSun, sunOnly];
  const d = {
    form,
    estimateOnly: false,
    planKey: "healthy",
    mealSizeId: "m2",
    frequencyKey: frequencies[0]!.key,
    eatingDays: ["mon", "tue"],
    startDate: "",
    bounds: { min: 2, max: 5 },
    sizeDays: null,
    isTrial: false,
    deliveryFrequencies: frequencies,
    durations: catalog.durations,
    eligibleAddons: [],
    qtyFor: () => 0,
    setAddonQty: vi.fn(),
    minStart: "2027-03-01",
    renewalBound: false,
    trialOpen: true,
    multiDayTrial: false,
    trialFrequencyName: undefined,
    trialWeekdays: ["sun"],
    trialMax: 6,
    pickedDays: [],
    setPickedDays: vi.fn(),
    trialStartOk: false,
    schedule: null,
    rules,
    quantity: true,
    unitsPerDelivery: [3, 4],
    setMealsPerWeek: vi.fn(),
    moveMealBetween: vi.fn(),
    trialMeals: 5,
    setTrialMeals: vi.fn(),
    trialMealMin: 1,
    trialMealMax: 6,
    mealSchedule: null,
    splitProblem: null,
    deliveryDays: frequencies[0]!.weekdays,
    toggleEating: vi.fn(),
    ...over,
  } as unknown as Draft;
  return <AppCurrencyProvider currency="CAD"><PlanSection d={d} catalog={catalog} /></AppCurrencyProvider>;
}

describe("PlanSection for a meal plan", () => {
  it("shows meals and split, not eating days", () => {
    render(<Harness />);
    expect(screen.getByText("Meals a week")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Wed meals" })).getByText("3")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Sun meals" })).getByText("4")).toBeInTheDocument();
    expect(screen.queryByText("Eating days")).toBeNull();
  });

  it("a meal trial shows trial meals, not trial days", () => {
    render(<Harness over={{ isTrial: true, mealSizeId: "m3" }} />);
    expect(screen.getByText("Trial meals")).toBeInTheDocument();
    expect(screen.queryByText("Trial days")).toBeNull();
    expect(screen.queryByText("Meals a week")).toBeNull();
  });

  it("hides save badges for meals", () => {
    render(<Harness />);
    expect(screen.queryByText(/−10%/)).toBeNull();
    expect(screen.queryByText(/Save 5%/)).toBeNull();
  });

  it("offers only delivery days as quick starts for a Sunday option", () => {
    render(<Harness over={{ deliveryFrequencies: [sunOnly], deliveryDays: ["sun"], unitsPerDelivery: [4] }} />);
    const labels = screen.getAllByRole("button").map((b) => b.textContent ?? "").filter((t) => /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+$/.test(t));
    expect(labels).toHaveLength(3);
    for (const l of labels) expect(l.startsWith("Sun,")).toBe(true);
  });

  it("never says bowls", () => {
    render(<Harness />);
    expect(document.body.textContent).not.toMatch(/bowl/i);
  });

  it("the Indian plan keeps its eating days and the tiffin category save badge", () => {
    render(<Harness over={{ quantity: false, rules: { ...rules, key: "tiffin", ordering: "days" } }} />);
    expect(screen.getByText("Eating days")).toBeInTheDocument();
    expect(screen.getByText("−5%")).toBeInTheDocument();
  });
});

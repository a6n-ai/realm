// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Trip } from "@/lib/deliveries/view";
import type { PlanView } from "@/lib/deliveries/view/adapter";
import { MealCountSheet } from "../meal-count-sheet";
import { PickSheet } from "../pick-sheet";
import { pickSheetFor } from "../registry";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/deliveries/customer-actions", () => ({ saveDeliveryMeals: save }));
vi.mock("@/lib/menu/pick-grid-actions", () => ({ loadPickGrid: () => new Promise(() => {}) }));
vi.mock("@/lib/menu/meal-actions", () => ({ saveMyMealSelections: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

beforeEach(() => save.mockReset().mockResolvedValue({ ok: true }));
afterEach(cleanup);

const DAY = 86_400_000;
const ctx = { cutoffHour: 18, timezone: "UTC", lastDeliveryDate: null, deliveryWeekdays: ["sun"], quantity: { weeklyUnits: 7, maxWeeks: 2 } };
const plan = { ctx } as unknown as PlanView;
const dishes = (chosen: number[], auto: number[] = []) => chosen.map((n, i) => ({ dishPublicId: `p${i}`, name: `Fx Meal ${i}`, chosen: n, auto: auto[i] ?? 0 }));
const trip = (o: { state?: string; chosen?: number[]; auto?: number[]; past?: boolean } = {}) =>
  ({
    date: "2026-09-27", deliveryId: "del-1", units: 7, status: o.past ? "cutoff-passed" : "upcoming", cutoffAt: Date.now() + (o.past ? -DAY : DAY),
    meals: { state: o.state ?? "calculated", units: 7, dishes: o.state === "no-menu" ? [] : dishes(o.chosen ?? [0, 0, 0, 0, 0], o.auto) },
  }) as unknown as Trip;
const sheet = (t: Trip, staff = false) => {
  const onDone = vi.fn();
  render(<MealCountSheet trip={t} plan={plan} open onDone={onDone} staff={staff} />);
  return onDone;
};
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sent = () => (save.mock.calls[0]![1] as { quantity: number }[]).map((p) => p.quantity);

describe("MealCountSheet", () => {
  it("shows the calculated split and saves every dish", async () => {
    const onDone = sheet(trip({ chosen: [2, 0, 0, 0, 0] }));
    expect(screen.getByText("We'll choose 5 meals for you")).toBeInTheDocument();
    click("Increase Fx Meal 1");
    click("Save meals");
    expect(save).toHaveBeenCalledWith("del-1", [2, 1, 0, 0, 0].map((quantity, i) => ({ dishPublicId: `p${i}`, quantity })));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("Meals saved for Sun, Sep 27."));
  });

  it("caps each dish at what is left", () => {
    sheet(trip({ chosen: [7, 0, 0, 0, 0] }));
    for (const b of screen.getAllByRole("button", { name: /^Increase / })) expect(b).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("All 7 meals chosen")).toBeInTheDocument();
  });

  it("a delivery over its units must come down first", () => {
    sheet(trip({ state: "over", chosen: [8, 0, 0, 0, 0] }));
    expect(screen.getByText("This delivery holds 7 meals")).toBeInTheDocument();
    click("Save meals");
    expect(save).not.toHaveBeenCalled();
    click("Decrease Fx Meal 0");
    click("Save meals");
    expect(sent()).toEqual([7, 0, 0, 0, 0]);
  });

  it("staff past the cutoff must account for every meal", () => {
    sheet(trip({ state: "saved", chosen: [2, 0, 0, 0, 0], auto: [5, 0, 0, 0, 0], past: true }), true);
    expect(screen.getByText("All 7 meals accounted for")).toBeInTheDocument();
    click("Decrease Fx Meal 0");
    expect(screen.getByText("Account for all 7 meals")).toBeInTheDocument();
    expect(screen.getByText("Account for all 7 meals (6 now)")).toBeInTheDocument();
    click("Increase Fx Meal 4");
    click("Save meals");
    expect(sent()).toEqual([6, 0, 0, 0, 1]);
  });

  it("a week without a menu says so", () => {
    sheet(trip({ state: "no-menu" }));
    expect(screen.getByText("This week's menu isn't released yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Increase / })).toBeNull();
    expect(screen.getByRole("button", { name: "Save meals" })).toHaveAttribute("aria-disabled", "true");
    click("Save meals");
    expect(save).not.toHaveBeenCalled();
  });
});

describe("pickSheetFor", () => {
  it("picks the sheet by ordering", () => {
    expect(pickSheetFor(plan)).toBe(MealCountSheet);
    expect(pickSheetFor({ ctx: { ...ctx, quantity: null } } as unknown as PlanView)).toBe(PickSheet);
  });
});

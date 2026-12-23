// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialSelections } from "@/lib/wizard/selections";
import { useHealthForm } from "../use-health-form";
import { healthCatalog, healthProps, releasedWeeks, SUN } from "./fixtures";

const reprice = vi.hoisted(() => vi.fn());
vi.mock("@/lib/wizard/actions", () => ({ reprice, validatePostal: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }) }));

const rig = (o: Parameters<typeof healthProps>[0] = {}) => renderHook(() => useHealthForm(healthProps(o)));

describe("useHealthForm", () => {
  beforeEach(() => { reprice.mockResolvedValue({ error: "no price" }); });
  afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

  it("starts at the first quick pick, split evenly", () => {
    const { result } = rig();
    expect(result.current.s.planKey).toBe("healthy");
    expect(result.current.mealsPerWeek).toBe(4);
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun_wed" }));
    expect(result.current.s.unitsPerDelivery).toEqual([2, 2]);
    act(() => result.current.setMealsPerWeek(7));
    expect(result.current.s.unitsPerDelivery).toEqual([4, 3]);
    act(() => result.current.moveMealBetween(0, 1));
    const moved = result.current.s.unitsPerDelivery;
    act(() => result.current.setMealsPerWeek(7));
    expect(result.current.s.unitsPerDelivery).toEqual(moved);
    expect(result.current.s.eatingDays).toEqual([]);
  });

  it("applies a single option without asking", () => {
    const { result } = rig({ catalog: healthCatalog({ frequencies: [SUN] }) });
    expect(result.current.s.frequencyKey).toBe("sun");
    act(() => result.current.set({ mealSizeId: "msz_a" }));
    expect(result.current.s.startDate).toBe("2026-12-13");
    expect(result.current.steps).toEqual(["meals", "schedule", "start"]);
    expect(result.current.reason).toBeNull();
    act(() => result.current.goNext());
    act(() => result.current.goNext());
    act(() => result.current.goNext());
    expect(result.current.step).toBe(2);
    expect(result.current.reason).toBeNull();
  });

  it("ends on Start, which carries the dishes", () => {
    const { result } = rig({ catalog: healthCatalog({ frequencies: [SUN] }), weeks: releasedWeeks });
    act(() => result.current.set({ mealSizeId: "msz_a" }));
    act(() => result.current.goNext());
    act(() => result.current.goNext());
    act(() => result.current.goNext());
    expect(result.current.steps).toEqual(["meals", "schedule", "start"]);
    expect(result.current.steps[result.current.step]).toBe("start");
    expect(result.current.offered.length).toBeGreaterThan(0);
  });

  it("a renewal keeps its meals a week", () => {
    const { result } = rig({ origin: "renew", initial: { ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun_wed", unitsPerDelivery: [3, 4] } });
    expect(result.current.mealsPerWeek).toBe(7);
  });

  it("picks the only regular size", () => {
    const base = healthCatalog({ trial: true });
    const { result } = rig({ catalog: { ...base, mealSizes: base.mealSizes.filter((m) => m.publicId !== "msz_b") } });
    expect(result.current.s.mealSizeId).toBe("msz_a");
    expect(result.current.touched).toBe(false);
  });

  it("touched turns on with a user change", () => {
    const first = rig();
    expect(first.result.current.touched).toBe(false);
    act(() => first.result.current.setMealsPerWeek(6));
    expect(first.result.current.touched).toBe(true);
    const second = rig({ weeks: releasedWeeks });
    expect(second.result.current.touched).toBe(false);
    act(() => second.result.current.setPick(0, "d1", 1));
    expect(second.result.current.touched).toBe(true);
  });

  it("refits to a Sunday-only option and moves the start", () => {
    const { result } = rig();
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun_wed" }));
    act(() => result.current.setMealsPerWeek(7));
    expect(result.current.s.startDate).toBe("2026-12-09");
    act(() => result.current.set({ frequencyKey: "sun" }));
    expect(result.current.s.unitsPerDelivery).toEqual([7]);
    expect(result.current.s.startDate).toBe("2026-12-13");
  });

  it("drops picks of a moved delivery", () => {
    const { result } = rig({ weeks: releasedWeeks });
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun", durationWeeks: 2 }));
    act(() => result.current.setPick(0, "d1", 2));
    expect(result.current.s.dishPicks).toEqual([{ delivery: 0, dishId: "d1", quantity: 2 }]);
    act(() => result.current.set({ startDate: "2026-12-20" }));
    expect(result.current.s.dishPicks).toBeUndefined();
    expect("dishPicks" in result.current.s).toBe(false);
  });

  it("keeps picks that still fit", () => {
    const { result } = rig({ weeks: releasedWeeks });
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun", durationWeeks: 2 }));
    act(() => result.current.setMealsPerWeek(4));
    act(() => result.current.setPick(1, "d2", 3));
    act(() => result.current.set({ durationWeeks: 4 }));
    expect(result.current.s.dishPicks).toEqual([{ delivery: 1, dishId: "d2", quantity: 3 }]);
    act(() => result.current.setMealsPerWeek(2));
    expect(result.current.s.dishPicks).toEqual([{ delivery: 1, dishId: "d2", quantity: 2 }]);
  });

  it("ignores a saved Indian cart", () => {
    sessionStorage.setItem("tiffin.wizard", JSON.stringify({ ...initialSelections, planKey: "veg", mealSizeId: "msz_thali" }));
    sessionStorage.setItem("tiffin.wizard.origin", "subscribe");
    const { result } = rig();
    expect(result.current.s.planKey).toBe("healthy");
    expect(result.current.s.mealSizeId).toBe("");
  });

  it("restores a saved cart with the dish picks that still fit and drops the rest", () => {
    const saved = { ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun", unitsPerDelivery: [2], durationWeeks: 2, startDate: "2026-12-13" };
    sessionStorage.setItem("tiffin.wizard", JSON.stringify({ ...saved, dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }, { delivery: 0, dishId: "zzz", quantity: 1 }, { delivery: 5, dishId: "d2", quantity: 1 }] }));
    sessionStorage.setItem("tiffin.wizard.origin", "subscribe");
    const { result } = rig({ weeks: releasedWeeks });
    expect(result.current.s.dishPicks).toEqual([{ delivery: 0, dishId: "d1", quantity: 2 }]);
  });

  it("restores a saved Health cart", () => {
    sessionStorage.setItem("tiffin.wizard", JSON.stringify({ ...initialSelections, planKey: "healthy", mealSizeId: "msz_b", frequencyKey: "sun_wed", unitsPerDelivery: [3, 4], durationWeeks: 2 }));
    sessionStorage.setItem("tiffin.wizard.origin", "subscribe");
    const { result } = rig();
    expect(result.current.s.mealSizeId).toBe("msz_b");
    expect(result.current.s.unitsPerDelivery).toEqual([3, 4]);
    expect(result.current.mealsPerWeek).toBe(7);
    expect(result.current.touched).toBe(true);
  });

  it("a trial sends meals as trialDays and no split", () => {
    const { result } = rig({ catalog: healthCatalog({ trial: true }), trial: { minMeals: 3, maxMeals: 6, weekdays: ["sun"] } });
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun_wed" }));
    act(() => result.current.setMealsPerWeek(7));
    act(() => result.current.set({ mealSizeId: "msz_trial" }));
    act(() => result.current.setTrialMeals(5));
    expect(result.current.isTrial).toBe(true);
    expect(result.current.s.trialDays).toBe(5);
    expect("unitsPerDelivery" in result.current.s).toBe(false);
    expect(result.current.planned).toEqual([{ date: "2026-12-13", units: 5 }]);
    act(() => result.current.setTrialMeals(99));
    expect(result.current.s.trialDays).toBe(6);
  });

  it("moves a meal between the two deliveries", () => {
    const { result } = rig();
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun_wed" }));
    act(() => result.current.setMealsPerWeek(7));
    act(() => result.current.moveMealBetween(1, 0));
    expect(result.current.s.unitsPerDelivery).toEqual([5, 2]);
  });

  it("a dish choice does not reprice, a plan change does", async () => {
    const { result } = rig({ weeks: releasedWeeks });
    act(() => result.current.set({ mealSizeId: "msz_a", frequencyKey: "sun", durationWeeks: 2 }));
    await vi.waitFor(() => expect(reprice).toHaveBeenCalledTimes(1));
    await act(async () => result.current.setPick(0, "d1", 2));
    await act(async () => result.current.clearPicks());
    expect(reprice).toHaveBeenCalledTimes(1);
    await act(async () => result.current.set({ durationWeeks: 4 }));
    expect(reprice).toHaveBeenCalledTimes(2);
  });

  it("prices only once the plan is complete", async () => {
    const { result } = rig();
    act(() => result.current.set({ mealSizeId: "msz_a" }));
    expect(reprice).not.toHaveBeenCalled();
    act(() => result.current.set({ frequencyKey: "sun" }));
    await vi.waitFor(() => expect(reprice).toHaveBeenCalledTimes(1));
    expect(reprice.mock.calls[0]![1]).toBeUndefined();
    expect(reprice.mock.calls[0]![2]).toBe("healthy");
    await vi.waitFor(() => expect(result.current.priceState.error).toBe(true));
  });
});

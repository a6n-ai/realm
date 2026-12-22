// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OverviewOrder } from "@/lib/orders/order-detail.page-data.d1";
import { OrderOverview } from "../order-summary-panel";

afterEach(cleanup);

const order = (o: Record<string, unknown>) =>
  ({
    publicId: "ord_1", deploymentId: "SUB-1", planName: "Health", mealSizeName: "Regular", frequencyName: "Wed and Sun", frequencyKey: "wed_sun", frequencyWeekdays: ["wed", "sun"],
    ordering: "quantity", unitsPerDelivery: [3, 4], eatingDays: null, includeSaturday: false, includeSunday: false, trialLength: null, trialWeekdays: null,
    categoryCounts: { meals: 1 }, addons: [], persons: 1, mealSlots: ["lunch"], startDate: "2026-09-27", durationWeeks: 2, tiffinCount: 14, pooledTiffinCount: 0,
    pricing: null, total: "210.00", perTiffinPrice: "15.00", fullName: "Meal Buyer", addressLine: "1 King St", addressUnit: null, city: "Toronto", postalCode: "M5V 1A1",
    deliveryInstructions: null, createdAt: 0, updatedAt: 0, ...o,
  }) as unknown as OverviewOrder;
const show = (o: Record<string, unknown> = {}) =>
  render(<OrderOverview order={order(o)} customer={null} zoneName="Toronto" timezone="UTC" currency="CAD" categoryLabels={{ meals: "Meals" }} />);
const term = (label: string) => screen.queryByText(label, { selector: "dt" });
const value = (label: string) => term(label)!.nextElementSibling;

describe("OrderOverview", () => {
  it("shows a meal plan's weekly meals and split", () => {
    show();
    expect(value("Meals per week")).toHaveTextContent(/^7$/);
    expect(value("Split")).toHaveTextContent("Wed 3 · Sun 4");
    expect(value("Meals")).toHaveTextContent("14 total");
    for (const gone of ["Persons", "Eating days", "Items", "Tiffins"]) expect(term(gone)).toBeNull();
    expect(screen.getByText(/14 meals ×/)).toBeInTheDocument();
  });
  it("shows Combined trips for a day order whose run carries more than one eating day", () => {
    show({ ordering: "days", unitsPerDelivery: null, frequencyKey: "mwf", frequencyWeekdays: ["mon", "wed", "fri"], eatingDays: ["mon", "tue", "wed", "thu", "fri"], categoryCounts: { sabzi: 2 }, tiffinCount: 20 });
    expect(term("Combined trips")).not.toBeNull();
  });
  it("never shows Combined trips for a meal order, even with stale eating days", () => {
    show({ frequencyKey: "mwf", frequencyWeekdays: ["mon", "wed", "fri"], unitsPerDelivery: [2, 2, 3], eatingDays: ["mon", "tue", "wed", "thu", "fri"] });
    expect(term("Combined trips")).toBeNull();
  });
  it("keeps a day order's rows", () => {
    show({ ordering: "days", unitsPerDelivery: null, frequencyKey: "5_day", frequencyWeekdays: null, categoryCounts: { sabzi: 2 }, tiffinCount: 20 });
    for (const kept of ["Persons", "Eating days", "Items"]) expect(term(kept)).not.toBeNull();
    expect(value("Tiffins")).toHaveTextContent("20 total");
    expect(term("Meals per week")).toBeNull();
    expect(screen.getByText(/20 tiffins ×/)).toBeInTheDocument();
  });
});

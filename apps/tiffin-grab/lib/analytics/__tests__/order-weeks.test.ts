import { describe, expect, it } from "vitest";
import { groupOrderCosts, groupOrderWeeks } from "../order-weeks.service";

const order = (n: string) => ({ orderPublicId: `ord_${n}`, deploymentId: `TG-${n}`, customer: `C ${n}`, mealSize: "Small thali" });

const trips = [
  { orderId: 1n, deliveryDate: "2026-11-03", tiffins: 1, free: 0, selling: 14, deductions: 2, revenue: 12, food: 4.95, unrated: false, order: order("1") },
  { orderId: 1n, deliveryDate: "2026-11-05", tiffins: 2, free: 0, selling: 28, deductions: 4, revenue: 24, food: 9.9, unrated: true, order: order("1") },
  { orderId: 2n, deliveryDate: "2026-11-04", tiffins: 1, free: 1, selling: 0, deductions: 0, revenue: 0, food: 4.95, unrated: false, order: order("2") },
  { orderId: 1n, deliveryDate: "2026-11-10", tiffins: 1, free: 0, selling: 14, deductions: 2, revenue: 12, food: 4.95, unrated: false, order: order("1") },
];

describe("groupOrderWeeks", () => {
  it("sums each order per Monday week, profit = revenue - food - driver, newest week first", () => {
    const weeks = groupOrderWeeks(trips, 3);
    expect(weeks.map((w) => w.key)).toEqual(["2026-11-09", "2026-11-02"]);
    const [, nov2] = weeks;
    // Lowest profit first, so losing orders surface at the top.
    expect(nov2!.orders.map((o) => o.deploymentId)).toEqual(["TG-2", "TG-1"]);
    expect(nov2!.orders[0]).toMatchObject({ free: 1, selling: 0, revenue: 0, profit: -7.95 });
    expect(nov2!.orders[1]).toMatchObject({ tiffins: 3, free: 0, selling: 42, deductions: 6, revenue: 36, food: 14.85, driver: 9, profit: 12.15, unrated: true });
    expect(nov2!.totals).toEqual({ orders: 2, tiffins: 4, free: 1, selling: 42, deductions: 6, revenue: 36, food: 19.8, driver: 12, profit: 4.2 });
  });
});

describe("groupOrderCosts weekly labels", () => {
  it("stay inside the filtered range", () => {
    const labels = groupOrderCosts(trips, 3, "weekly", { from: "2026-11-04", to: "2026-11-10" }).map((w) => w.label);
    expect(labels).toEqual(["Nov 9 – Nov 10", "Nov 4 – Nov 8"]);
    expect(groupOrderCosts(trips, 3, "weekly", { from: "2026-11-01", to: "2026-11-09" })[0]!.label).toBe("Nov 9");
  });
});

describe("groupOrderCosts daily", () => {
  it("keeps each delivery day separate so day cards can drill into that day's orders", () => {
    const days = groupOrderCosts(trips, 3, "daily");
    expect(days.map((d) => d.key)).toEqual(["2026-11-10", "2026-11-05", "2026-11-04", "2026-11-03"]);
    expect(days.find((d) => d.key === "2026-11-05")!.orders[0]).toMatchObject({
      deploymentId: "TG-1",
      tiffins: 2,
      revenue: 24,
      food: 9.9,
      driver: 6,
      profit: 8.1,
    });
  });
});

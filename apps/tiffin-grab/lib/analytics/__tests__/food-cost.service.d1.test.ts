import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { foodCostByDate, foodCostByTrip } from "../food-cost.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("food-cost.service.d1", () => {
  it("computes days & quantity food cost with swaps, addons, weekend categories, complimentary tiffins, WP exclusion, and org isolation", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;

    // Categories + cost rates
    const [sabziCat] = await h.db.insert(s.dishCategories).values({ key: "sabzi_fc", label: "Sabzi", tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz", selectable: true } as never).returning();
    await h.db.insert(s.dishCategories).values([
      { key: "daal_fc", label: "Daal", tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz", selectable: true },
      { key: "rice_fc", label: "Rice", tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz", selectable: true },
      { key: "roti_fc", label: "Roti", tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti", selectable: false },
      { key: "wknd_fc", label: "Weekend", tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz", selectable: true, weekend: true },
    ] as never);

    await h.db.insert(s.categoryCostRates).values([
      { category: "sabzi_fc", planId: null, organizationId: null, costBase: "0.00", costPerTu: "2.2000" },
      { category: "daal_fc", planId: null, organizationId: null, costBase: "0.54", costPerTu: "1.0400" },
      { category: "rice_fc", planId: null, organizationId: null, costBase: "0.00", costPerTu: "1.0500" },
      { category: "roti_fc", planId: null, organizationId: null, costBase: "0.00", costPerTu: "1.2000" },
      { category: "wknd_fc", planId: null, organizationId: null, costBase: "4.00", costPerTu: "0.0000" },
    ] as never);

    // Meal size items for a1: sabzi 1.5 TU ($3.30), daal 1.0 TU ($1.58), wknd 1.0 TU ($4.00 on Sat/Sun only)
    // Addon for a1: roti 1.0 TU x 1 ($1.20)
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: a1.order.mealSizeId, name: "Sabzi", category: "sabzi_fc", planId: a1.order.planId, tuAmount: "1.50", sortOrder: 1 },
      { mealSizeId: a1.order.mealSizeId, name: "Daal", category: "daal_fc", planId: a1.order.planId, tuAmount: "1.00", sortOrder: 2 },
      { mealSizeId: a1.order.mealSizeId, name: "Weekend", category: "wknd_fc", planId: a1.order.planId, tuAmount: "1.00", sortOrder: 3 },
    ] as never);
    await h.db.insert(s.orderAddons).values({
      orderId: a1.order.id,
      addonKey: "roti_addon_fc",
      addonName: "Extra Roti",
      category: "roti_fc",
      planId: a1.order.planId,
      tuAmount: "1.00",
      pricePerTiffin: "2.00",
      qty: 1,
      amount: "2.00",
      organizationId: orgId,
    } as never);

    // Trip 1 (2026-03-10 Tue): covers 2026-03-10 (Tue) and 2026-03-11 (Wed), tiffinUnits=2 -> persons=1.
    // On 2026-03-10: no swap -> sabzi(3.30) + daal(1.58) + roti(1.20) = 6.08
    // On 2026-03-11: swap daal -> rice -> sabzi(3.30) + rice(1.05) + roti(1.20) = 5.55
    // Total Trip 1 = 11.63
    const [trip1] = await h.db.insert(s.deliveries).values({
      orderId: a1.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-10",
      coversDates: ["2026-03-10", "2026-03-11"],
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 2,
    } as never).returning();
    await h.db.insert(s.deliveryCategorySwaps).values({
      deliveryId: trip1!.id,
      forDate: "2026-03-11",
      fromCategory: "daal_fc",
      toCategory: "rice_fc",
      qtyFrom: 1,
      qtyTo: 1,
      organizationId: orgId,
    } as never);

    // Trip 2 (2026-03-14 Sat, complimentary): weekend only -> wknd(4.00) * 1 = 4.00; freeFood = 4.00, freeTiffins = 1
    await h.db.insert(s.deliveries).values({
      orderId: a1.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-14",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
      complimentaryNote: "Free Sat",
    } as never);

    // Quantity order in same org (uses readMealCounts + dishes)
    const [fcRow] = await h.db.insert(s.foodCategories).values({ key: "tiffin_fc", name: "Tiffin FC", template: "tiffin" } as never).returning();
    void fcRow;
    const qOrd = await seedOrder(h.db, "active");
    await h.db.update(s.plans).set({ foodCategory: "tiffin_fc", planType: "tiffin" }).where(eq(s.plans.id, qOrd.order.planId));
    await h.db.update(s.orders).set({
      organizationId: orgId,
      ordering: "quantity",
      unitsPerDelivery: [2],
      tiffinCount: 2,
    }).where(eq(s.orders.id, qOrd.order.id));
    await h.db.insert(s.mealSizeItems).values({
      mealSizeId: qOrd.order.mealSizeId,
      name: "Sabzi",
      category: "sabzi_fc",
      planId: qOrd.order.planId,
      tuAmount: "1.50",
      sortOrder: 1,
    } as never);
    const [dishQ] = await h.db.insert(s.dishes).values({ name: "Paneer FC", category: "sabzi_fc", planId: qOrd.order.planId } as never).returning();
    const [weekQ] = await h.db.insert(s.menuWeeks).values({ weekStart: "2026-03-09", foodCategory: "tiffin_fc", status: "released", orderCutoff: mar10 } as never).returning();
    await h.db.insert(s.menuItems).values({ menuWeekId: weekQ!.id, dayOfWeek: "thu", categoryId: sabziCat!.id, dishId: dishQ!.id, isDefault: true, position: 1 } as never);
    const [tripQ] = await h.db.insert(s.deliveries).values({
      orderId: qOrd.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-12",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 2,
    } as never).returning();
    // 2 meals chosen at sabzi 1.5 TU ($3.30 each) = $6.60
    await h.db.insert(s.deliveryDishPicks).values({
      deliveryId: tripQ!.id,
      dishId: dishQ!.id,
      quantity: 2,
      autoQuantity: 0,
      organizationId: orgId,
    } as never);

    // WP-migrated order (must be excluded by deliveredWhere)
    const wp = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ organizationId: orgId, pricingSnapshot: { wordpress: {} } }).where(eq(s.orders.id, wp.order.id));
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: wp.order.mealSizeId, name: "Sabzi", category: "sabzi_fc", planId: wp.order.planId, tuAmount: "1.00", sortOrder: 1 } as never);
    await h.db.insert(s.deliveries).values({
      orderId: wp.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
    } as never);

    // Other org order (must be excluded)
    const other = await seedOrder(h.db, "active");
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: other.order.mealSizeId, name: "Sabzi", category: "sabzi_fc", planId: other.order.planId, tuAmount: "1.00", sortOrder: 1 } as never);
    await h.db.insert(s.deliveries).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 1,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ);
    const tripsOut = await foodCostByTrip(h.db, scope, "2026-03-01", "2026-03-31", mar10);
    expect(tripsOut).toHaveLength(3);

    const byDate = await foodCostByDate(h.db, scope, "2026-03-01", "2026-03-31", mar10);
    expect(byDate.get("2026-03-10")?.foodCost).toBeCloseTo(11.63, 2);
    expect(byDate.get("2026-03-10")?.freeFood).toBe(0);
    expect(byDate.get("2026-03-12")?.foodCost).toBeCloseTo(6.6, 2);
    expect(byDate.get("2026-03-14")?.foodCost).toBeCloseTo(4.0, 2);
    expect(byDate.get("2026-03-14")?.freeFood).toBeCloseTo(4.0, 2);
    expect(byDate.get("2026-03-14")?.freeTiffins).toBe(1);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await foodCostByTrip(h.db, empty, "2026-03-01", "2026-03-31", mar10)).toEqual([]);
    expect((await foodCostByDate(h.db, empty, "2026-03-01", "2026-03-31", mar10)).size).toBe(0);
  });
});

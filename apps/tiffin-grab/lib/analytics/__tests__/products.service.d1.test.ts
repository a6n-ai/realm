import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import {
  getAddonSales,
  getPaidByTier,
  getPaidByTierAndDiet,
  getPickers,
  getProductSales,
  getProductStats,
  getSizeSales,
  getTopDishes,
  tiffinsBySize,
} from "../products.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("products.service.d1", () => {
  it("computes product stats, top dishes, addon cents->dollars, size/tier sales with tax/refund/cancelled-paid, and org isolation", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    await h.db.update(s.plans).set({ name: "Veg" }).where(eq(s.plans.id, a1.order.planId));
    await h.db.update(s.mealSizes).set({ name: "Medium Veg", tier: "medium" }).where(eq(s.mealSizes.id, a1.order.mealSizeId));

    // $100 subtotal + $13 tax = $113.00 paid; $22.60 refund -> refund ex tax = $20.00 -> net = $80.00
    await h.db.update(s.orders).set({
      total: "113.00",
      tiffinCount: 10,
      durationWeeks: 4,
      pricingSnapshot: { subtotal: 100, taxTotal: 13, total: 113, tiffinCount: 10 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a1.order.id));
    const [pay1] = await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: orgId,
      amount: "113.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: pay1!.id,
      organizationId: orgId,
      direction: "debit",
      type: "refund",
      amount: "22.60",
      createdAt: mar10,
    } as never);

    await h.db.insert(s.orderAddons).values({
      orderId: a1.order.id,
      addonKey: "extra_roti_p1",
      addonName: "Extra Roti",
      category: "roti",
      planId: a1.order.planId,
      tuAmount: "1.00",
      pricePerTiffin: "2.50",
      qty: 2,
      amount: "15.00",
      organizationId: orgId,
    } as never);

    const [cat] = await h.db.insert(s.dishCategories).values({ key: "sabzi_p1", label: "Sabzi" } as never).returning();
    const [dish1] = await h.db.insert(s.dishes).values({ name: "Paneer Tikka", category: "sabzi_p1", planId: a1.order.planId } as never).returning();
    const [dish2] = await h.db.insert(s.dishes).values({ name: "Dal Tadka", category: "sabzi_p1", planId: a1.order.planId } as never).returning();
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart: "2026-03-09", orderCutoff: mar10, status: "released" } as never).returning();

    await h.db.insert(s.mealSelections).values([
      { orderId: a1.order.id, menuWeekId: week!.id, dayOfWeek: "tue", categoryId: cat!.id, personIndex: 1, pickIndex: 1, dishId: dish1!.id, organizationId: orgId },
      { orderId: a1.order.id, menuWeekId: week!.id, dayOfWeek: "wed", categoryId: cat!.id, personIndex: 1, pickIndex: 1, dishId: dish1!.id, organizationId: orgId },
      { orderId: a1.order.id, menuWeekId: week!.id, dayOfWeek: "thu", categoryId: cat!.id, personIndex: 1, pickIndex: 1, dishId: dish2!.id, organizationId: orgId },
    ] as never);

    const [del1] = await h.db.insert(s.deliveries).values({
      orderId: a1.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-11",
      status: "scheduled",
      cutoffAt: mar10,
      tiffinUnits: 2,
    } as never).returning();

    // Cancelled-but-paid quantity order in same org: counts in dish picks & revenue, excluded from liveOrders (addon/product sales)
    const a2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.plans).set({ name: "Non-Veg" }).where(eq(s.plans.id, a2.order.planId));
    await h.db.update(s.mealSizes).set({ name: "Budget Non-Veg", tier: "budget" }).where(eq(s.mealSizes.id, a2.order.mealSizeId));
    await h.db.update(s.orders).set({
      organizationId: orgId,
      ordering: "quantity",
      unitsPerDelivery: [2],
      durationWeeks: 2,
      total: "30.00",
      tiffinCount: 2,
      pricingSnapshot: { subtotal: 30, taxTotal: 0, total: 30, tiffinCount: 2 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a2.order.id));
    await h.db.insert(s.payments).values({
      orderId: a2.order.id,
      organizationId: orgId,
      amount: "30.00",
      status: "simulated_paid",
      method: "cash",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);
    await h.db.insert(s.orderAddons).values({
      orderId: a2.order.id,
      addonKey: "cancelled_addon",
      addonName: "Cancelled Addon",
      category: "roti",
      planId: a2.order.planId,
      tuAmount: "1.00",
      pricePerTiffin: "5.00",
      qty: 1,
      amount: "5.00",
      organizationId: orgId,
    } as never);
    const [del2] = await h.db.insert(s.deliveries).values({
      orderId: a2.order.id,
      organizationId: orgId,
      deliveryDate: "2026-03-12",
      status: "scheduled",
      cutoffAt: mar10,
      tiffinUnits: 3,
    } as never).returning();
    await h.db.insert(s.deliveryDishPicks).values({
      deliveryId: del2!.id,
      dishId: dish2!.id,
      quantity: 3,
      autoQuantity: 0,
      organizationId: orgId,
    } as never);

    // Other org order (must never appear)
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ total: "999.00", pricingSnapshot: { subtotal: 999, taxTotal: 0, total: 999 }, createdAt: mar10 }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({ orderId: other.order.id, organizationId: other.org.id, amount: "999.00", status: "paid", method: "stripe", capturedAt: mar10, createdAt: mar10 } as never);
    await h.db.insert(s.orderAddons).values({ orderId: other.order.id, addonKey: "other_addon", addonName: "Other Addon", category: "roti", planId: other.order.planId, tuAmount: "1.00", pricePerTiffin: "10.00", qty: 1, amount: "99.00", organizationId: other.org.id } as never);
    await h.db.insert(s.mealSelections).values({ orderId: other.order.id, menuWeekId: week!.id, dayOfWeek: "tue", categoryId: cat!.id, personIndex: 1, pickIndex: 1, dishId: dish1!.id, organizationId: other.org.id } as never);
    await h.db.insert(s.deliveries).values({ orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-03-11", status: "scheduled", cutoffAt: mar10, tiffinUnits: 5 } as never);
    void del1;

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ);

    // mealSelections: 3 (Paneer Tikka x2, Dal Tadka x1); deliveryDishPicks: 3 (Dal Tadka x3) -> Dal Tadka = 4, Paneer Tikka = 2
    expect(await getProductStats(h.db, scope)).toEqual({
      totalSelections: 6,
      distinctDishes: 3,
      ordersWithPicks: 2,
      topDish: "Dal Tadka",
    });
    expect(await getTopDishes(h.db, 8, scope)).toEqual([
      { dish: "Dal Tadka", category: "Sabzi", plan: "Veg", n: 4 },
      { dish: "Paneer Tikka", category: "Sabzi", plan: "Veg", n: 2 },
    ]);
    expect(await getAddonSales(h.db, scope)).toEqual([
      { name: "Extra Roti", qty: 2, amount: 15 },
    ]);
    expect(await getProductSales(h.db, scope)).toEqual([
      { size: "Medium Veg", weeks: 4, orders: 1, revenue: 80 },
    ]);
    expect(await getPickers(h.db, scope)).toEqual({ pickers: 2, customers: 2 });

    const tiffins = await tiffinsBySize(h.db, scope);
    expect(tiffins).toEqual(
      expect.arrayContaining([
        { plan: "Veg", key: expect.any(String), name: "Medium Veg", custom: false, tiffins: 2 },
        { plan: "Non-Veg", key: expect.any(String), name: "Budget Non-Veg", custom: false, tiffins: 3 },
      ]),
    );

    const sizeSales = await getSizeSales(h.db, scope);
    expect(sizeSales.find((x) => x.size === "Medium Veg")).toEqual({ plan: "Veg", size: "Medium Veg", custom: false, revenue: 80, tiffins: 2 });
    expect(sizeSales.find((x) => x.size === "Budget Non-Veg")).toEqual({ plan: "Non-Veg", size: "Budget Non-Veg", custom: false, revenue: 30, tiffins: 3 });

    expect(await getPaidByTier(h.db, scope)).toEqual([
      { tier: "Medium", key: "medium", payments: 1, paid: 80 },
      { tier: "Budget", key: "budget", payments: 1, paid: 30 },
    ]);
    expect(await getPaidByTierAndDiet(h.db, scope)).toEqual(
      expect.arrayContaining([
        { tier: "Medium", tierKey: "medium", diet: "Veg", paid: 80 },
        { tier: "Budget", tierKey: "budget", diet: "Non-Veg", paid: 30 },
      ]),
    );

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await getProductStats(h.db, empty)).toEqual({ totalSelections: 0, distinctDishes: 0, ordersWithPicks: 0, topDish: null });
    expect(await getTopDishes(h.db, 8, empty)).toEqual([]);
    expect(await getAddonSales(h.db, empty)).toEqual([]);
    expect(await getProductSales(h.db, empty)).toEqual([]);
    expect(await getPickers(h.db, empty)).toEqual({ pickers: 0, customers: 0 });
    expect(await getSizeSales(h.db, empty)).toEqual([]);
    expect(await getPaidByTier(h.db, empty)).toEqual([]);
    expect(await getPaidByTierAndDiet(h.db, empty)).toEqual([]);
  });
});

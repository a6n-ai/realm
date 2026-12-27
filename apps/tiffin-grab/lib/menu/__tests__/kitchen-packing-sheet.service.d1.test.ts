import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { dailyLabelSheet } from "../daily-labels.service.d1";
import { getKitchenPackingSheet } from "../kitchen-packing-sheet.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
const nextMonday = () => addDays("2032-02-02", 7 * (weeks += 1));

async function setupDayMenu() {
  const k = tag();
  const weekStart = nextMonday();
  const tue = addDays(weekStart, 1);
  const { order, org, user } = await seedOrder(h.db, "active");
  await h.db.update(s.users).set({ phone: "4035550101" }).where(eq(s.users.id, user.id));
  await h.db.update(s.orders).set({ fullName: "Asha Patel", persons: 1, categoryCounts: { [`sabzi_${k}`]: 1, [`roti_${k}`]: 1 } } as never).where(eq(s.orders.id, order.id));
  await h.db.insert(s.payments).values({ orderId: order.id, status: "paid", method: "stripe", amount: "200.00", organizationId: org.id } as never);

  const [sabzi, roti] = await h.db.insert(s.dishCategories).values([
    { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 0, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    { key: `roti_${k}`, label: "Roti", enabled: true, selectable: false, sortOrder: 1, tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti" },
  ] as never).returning();
  await h.db.insert(s.categoryPlans).values([
    { categoryId: sabzi!.id, planId: order.planId },
    { categoryId: roti!.id, planId: order.planId },
  ] as never);
  await h.db.insert(s.mealSizeItems).values([
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi", category: sabzi!.key, tuAmount: "1.50", sortOrder: 0 },
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Roti", category: roti!.key, tuAmount: "1.00", sortOrder: 1 },
  ] as never);

  const [dSabzi1, dSabzi2, dRoti] = await h.db.insert(s.dishes).values([
    { name: `Paneer ${k}`, planId: order.planId, category: sabzi!.key },
    { name: `Bhindi ${k}`, planId: order.planId, category: sabzi!.key },
    { name: "Roti", planId: order.planId, category: roti!.key },
  ] as never).returning();

  const [week] = await h.db.insert(s.menuWeeks).values({ weekStart, foodCategory: "tiffin", status: "released", orderCutoff: Date.UTC(2030, 0, 1) } as never).returning();
  await h.db.insert(s.menuItems).values([
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dSabzi1!.id, isDefault: true, position: 0 },
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dSabzi2!.id, isDefault: false, position: 1 },
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: roti!.id, dishId: dRoti!.id, isDefault: true, position: 0 },
    { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dSabzi2!.id, isDefault: true, position: 0 },
    { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: roti!.id, dishId: dRoti!.id, isDefault: true, position: 0 },
  ] as never).onConflictDoNothing();

  return { k, weekStart, tue, order, org, sabzi: sabzi!, roti: roti!, dSabzi1: dSabzi1!, dSabzi2: dSabzi2!, dRoti: dRoti!, week: week! };
}

describe("kitchen-packing-sheet.service.d1", () => {
  it("packs a bowl and a parantha from their own dish categories beside a thali of the same plan", async () => {
    const w = await setupDayMenu();
    // Both are unique, and the next test sets the day up again.
    await h.db.update(s.users).set({ phone: null }).where(eq(s.users.phone, "4035550101"));
    await h.db.update(s.dishes).set({ name: `Roti ${w.k}` }).where(eq(s.dishes.id, w.dRoti.id));
    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.mealSizes).set({ planId: w.order.planId, mealStyle: "bowls" }).where(eq(s.mealSizes.id, order.mealSizeId));
    await h.db.update(s.orders).set({ organizationId: w.org.id, planId: w.order.planId, fullName: "Bowl Buyer", persons: 1, categoryCounts: { [`bowl_${w.k}`]: 1, [`par_${w.k}`]: 1 } } as never).where(eq(s.orders.id, order.id));
    await h.db.insert(s.payments).values({ orderId: order.id, status: "paid", method: "stripe", amount: "200.00", organizationId: w.org.id } as never);
    const cats = await h.db.insert(s.dishCategories).values([
      // By count: a 16oz weight portion is packed as two 8oz containers.
      { key: `bowl_${w.k}`, label: "Bowl", enabled: true, selectable: true, sortOrder: 2, tuUnitType: "count", tuUnitSize: "1.00", tuUnitLabel: "bowl" },
      { key: `par_${w.k}`, label: "Parantha", enabled: true, selectable: false, sortOrder: 3, tuUnitType: "count", tuUnitSize: "2.00", tuUnitLabel: "parantha" },
    ] as never).returning();
    for (const [i, c] of cats.entries()) {
      await h.db.insert(s.categoryPlans).values({ categoryId: c.id, planId: w.order.planId } as never);
      await h.db.insert(s.mealSizeItems).values({ mealSizeId: order.mealSizeId, planId: w.order.planId, name: c.label, category: c.key, tuAmount: "1.00", sortOrder: i } as never);
      const [dish] = await h.db.insert(s.dishes).values({ name: `${i ? "Aloo Parantha" : "Rajma Bowl"} ${w.k}`, planId: w.order.planId, category: c.key } as never).returning();
      await h.db.insert(s.menuItems).values({ menuWeekId: w.week.id, dayOfWeek: "mon", categoryId: c.id, dishId: dish!.id, isDefault: true, position: 0 } as never);
    }
    await h.db.insert(s.deliveries).values([order.id, w.order.id].map((orderId) => ({ orderId, organizationId: w.org.id, deliveryDate: w.weekStart, status: "scheduled", cutoffAt: Date.UTC(2035, 0, 1), tiffinUnits: 1 })) as never);

    const sheet = await getKitchenPackingSheet(h.db, w.weekStart, [w.org.id]);
    const items = (name: string) => JSON.stringify(sheet.rows.find((r) => r.customerName === name)!.items);
    expect(items("Bowl Buyer")).toMatch(/Rajma Bowl \S+ - 1 bowl".*"2 Aloo Parantha/);
    expect(items("Bowl Buyer")).not.toMatch(/Paneer|roti/i);
    expect(items("Asha Patel")).toMatch(/Paneer.*roti/i);
    expect(items("Asha Patel")).not.toMatch(/Bowl|parantha/i);
  });

  it("a Sunday drop packs and labels the next week's dishes, even when the week it leaves in has no menu", async () => {
    const w = await setupDayMenu();
    await h.db.update(s.users).set({ phone: null }).where(eq(s.users.phone, "4035550101"));
    await h.db.update(s.dishes).set({ name: `Roti ${w.k}` }).where(eq(s.dishes.id, w.dRoti.id));
    await h.db.update(s.menuWeeks).set({ status: "draft" } as never).where(eq(s.menuWeeks.weekStart, addDays(w.weekStart, -7)));
    const sunday = addDays(w.weekStart, -1);
    await h.db.insert(s.deliveries).values({ orderId: w.order.id, organizationId: w.org.id, deliveryDate: sunday, coversDates: [w.weekStart, w.tue], status: "scheduled", cutoffAt: Date.UTC(2035, 0, 1), tiffinUnits: 2 } as never);

    const packed = (await getKitchenPackingSheet(h.db, sunday, [w.org.id])).rows;
    expect(packed.map((r) => [r.forDate, r.items[0]])).toEqual([[w.weekStart, `Paneer ${w.k} - 12oz`], [w.tue, `Bhindi ${w.k} - 12oz`]]);
    const { labels } = await dailyLabelSheet(h.db, sunday, [w.org.id]);
    expect(labels.map((l) => [l.forDate, l.lines[0]!.dish]).sort()).toEqual([[w.weekStart, `Paneer ${w.k}`], [w.tue, `Bhindi ${w.k}`]]);
  });

  it("packs day deliveries with picks, carried days, extra tiffins, summary totals, and fails closed on visible", async () => {
    const w = await setupDayMenu();
    const [dlv] = await h.db.insert(s.deliveries).values({
      orderId: w.order.id,
      organizationId: w.org.id,
      deliveryDate: w.weekStart,
      coversDates: [w.weekStart, w.tue],
      status: "scheduled",
      cutoffAt: Date.UTC(2035, 0, 1),
      tiffinUnits: 1,
      routeDriverName: "Driver Sam",
      routeStopNumber: 3,
    } as never).returning();

    await h.db.insert(s.mealSelections).values({
      orderId: w.order.id,
      menuWeekId: w.week.id,
      dayOfWeek: "mon",
      categoryId: w.sabzi.id,
      personIndex: 1,
      pickIndex: 1,
      dishId: w.dSabzi2.id,
      organizationId: w.org.id,
    } as never);

    // Another org's order and an unpaid order on the same day must not appear when scoped or pending payment.
    const other = await seedOrder(h.db, "active");
    await h.db.insert(s.payments).values({ orderId: other.order.id, status: "paid", method: "stripe", amount: "200.00", organizationId: other.org.id } as never);
    await h.db.insert(s.deliveries).values({ orderId: other.order.id, organizationId: other.org.id, deliveryDate: w.weekStart, status: "scheduled", cutoffAt: 1, tiffinUnits: 1 } as never);

    const unpaid = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ organizationId: w.org.id }).where(eq(s.orders.id, unpaid.order.id));
    await h.db.insert(s.payments).values({ orderId: unpaid.order.id, status: "pending_verification", method: "etransfer", amount: "200.00", organizationId: w.org.id } as never);
    await h.db.insert(s.deliveries).values({ orderId: unpaid.order.id, organizationId: w.org.id, deliveryDate: w.weekStart, status: "scheduled", cutoffAt: 1, tiffinUnits: 1 } as never);

    expect(await getKitchenPackingSheet(h.db, w.weekStart, [])).toEqual({
      dateIso: w.weekStart,
      itemHeaders: [],
      rows: [],
      summary: [],
    });

    const sheet = await getKitchenPackingSheet(h.db, w.weekStart, [w.org.id]);
    expect(sheet.itemHeaders).toEqual(["Item1", "Item2"]);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[0]).toMatchObject({
      deliveryPublicId: dlv!.id,
      deliveryDate: w.weekStart,
      forDate: w.weekStart,
      forLabel: "For Mon",
      customerName: "Asha Patel",
      phone: "4035550101",
      routeDriver: "Driver Sam",
      routeStopNumber: 3,
      orderId: w.order.deploymentId,
      items: [`Bhindi ${w.k} - 12oz`, "4 Rotis"],
    });
    expect(sheet.rows[1]).toMatchObject({
      forDate: w.tue,
      forLabel: "For Tue",
      items: [`Bhindi ${w.k} - 12oz`, "4 Rotis"],
    });
    expect(sheet.summary).toEqual([
      { dish: `Bhindi ${w.k}`, portion: "12oz", totalQuantity: 2 },
      { dish: "Roti", portion: "roti", totalQuantity: 8 },
    ]);
  });

  it("formats quantity (healthy) deliveries with chosen + auto meal counts and no-menu fallback", async () => {
    const k = tag();
    const weekStart = nextMonday();
    const { order, org } = await seedOrder(h.db, "active");
    const [plan] = await h.db.insert(s.plans).values({ key: `hq_${k}`, name: "Health", foodCategory: "healthy", planType: "healthy" } as never).returning();
    const [size] = await h.db.insert(s.mealSizes).values({ key: `hsz_${k}`, name: "5 Meals", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "50.00" } as never).returning();
    await h.db.update(s.orders).set({ planId: plan!.id, mealSizeId: size!.id, ordering: "quantity", unitsPerDelivery: [3], fullName: "Zed" } as never).where(eq(s.orders.id, order.id));
    await h.db.insert(s.payments).values({ orderId: order.id, status: "paid", method: "stripe", amount: "200.00", organizationId: org.id } as never);

    const [dlv] = await h.db.insert(s.deliveries).values({
      orderId: order.id,
      organizationId: org.id,
      deliveryDate: weekStart,
      status: "scheduled",
      cutoffAt: Date.UTC(2000, 0, 1),
      tiffinUnits: 3,
    } as never).returning();

    // Before a week is released, reports "(no menu)".
    const noMenu = await getKitchenPackingSheet(h.db, weekStart, [org.id], "healthy");
    expect(noMenu.rows).toHaveLength(1);
    expect(noMenu.rows[0]!.items).toEqual(["3 meals (no menu)"]);

    // With a released week and saved picks, reports dish xN (auto).
    const [cat] = await h.db.insert(s.dishCategories).values({ key: `bowl_${k}`, label: "Bowl", enabled: true, selectable: true, sortOrder: 0 } as never).returning();
    await h.db.insert(s.categoryPlans).values({ categoryId: cat!.id, planId: plan!.id } as never);
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: size!.id, planId: plan!.id, name: "Bowl", category: cat!.key, sortOrder: 0 } as never);
    const [dish] = await h.db.insert(s.dishes).values({ name: `Quinoa Bowl ${k}`, planId: plan!.id, category: cat!.key } as never).returning();
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart, foodCategory: "healthy", status: "released", orderCutoff: 1 } as never).returning();
    await h.db.insert(s.menuItems).values({ menuWeekId: week!.id, dayOfWeek: "mon", categoryId: cat!.id, dishId: dish!.id, isDefault: true, position: 0 } as never);
    await h.db.insert(s.deliveryDishPicks).values({ deliveryId: dlv!.id, dishId: dish!.id, quantity: 2, autoQuantity: 1 } as never);

    const sheet = await getKitchenPackingSheet(h.db, weekStart, [org.id], "healthy", undefined, Date.UTC(2025, 0, 1));
    expect(sheet.rows[0]!.items).toEqual([`Quinoa Bowl ${k} x3 (1 auto)`]);
    expect(sheet.summary).toEqual([{ dish: `Quinoa Bowl ${k}`, portion: "meal", totalQuantity: 3 }]);
  });
});

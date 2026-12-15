import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildMealsGrid } from "../meals-grid.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
const nextMonday = () => addDays("2033-03-07", 7 * (weeks += 1));

describe("meals-grid.d1", () => {
  it("builds cells, carried lock notes, fixed vs selectable slots, and returns no-week / no-dates when empty", async () => {
    const k = tag();
    const weekStart = nextMonday();
    const tue = addDays(weekStart, 1);
    const { order, org } = await seedOrder(h.db, "active");
    const [otherPlan] = await h.db.insert(s.plans).values({ key: `nv${k}`, name: `NV ${k}`, foodCategory: "tiffin" } as never).returning();
    const [sabzi, roti] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 0, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `roti_${k}`, label: "Roti", enabled: true, selectable: false, sortOrder: 1, tuUnitType: "count", tuUnitSize: "4.00", tuUnitLabel: "roti" },
    ] as never).returning();
    await h.db.insert(s.categoryPlans).values([
      { categoryId: sabzi!.id, planId: order.planId },
      { categoryId: roti!.id, planId: order.planId },
    ] as never);
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi", category: sabzi!.key, tuAmount: "1.00", sortOrder: 0 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Roti", category: roti!.key, tuAmount: "1.00", sortOrder: 1 },
    ] as never);
    await h.db.update(s.orders).set({ startDate: weekStart, categoryCounts: { [sabzi!.key]: 1, [roti!.key]: 1 } } as never).where(eq(s.orders.id, order.id));
    const [freshOrder] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));

    const settings = { timezone: "America/Edmonton", cutoffHour: 18 };
    const now = Date.parse(`${weekStart}T12:00:00Z`);

    expect(await buildMealsGrid(h.db, freshOrder!, settings, weekStart, [], now)).toEqual({ empty: "no-week" });

    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart, foodCategory: "tiffin", status: "released", orderCutoff: 1 } as never).returning();
    const [dVeg, dNv, dRoti] = await h.db.insert(s.dishes).values([
      { name: `Dal ${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Chicken ${k}`, planId: otherPlan!.id, category: sabzi!.key },
      { name: `Roti ${k}`, planId: order.planId, category: roti!.key },
    ] as never).returning();
    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dVeg!.id, isDefault: true, position: 0 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dNv!.id, isDefault: false, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: roti!.id, dishId: dRoti!.id, isDefault: true, position: 0 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dVeg!.id, isDefault: true, position: 0 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: roti!.id, dishId: dRoti!.id, isDefault: true, position: 0 },
    ] as never);

    expect(await buildMealsGrid(h.db, freshOrder!, settings, weekStart, [], now)).toEqual({ empty: "no-dates" });

    await h.db.insert(s.deliveries).values({
      orderId: order.id,
      organizationId: org.id,
      deliveryDate: weekStart,
      coversDates: [weekStart, tue],
      status: "scheduled",
      cutoffAt: now + 60_000,
      tiffinUnits: 1,
    } as never);

    const res = await buildMealsGrid(h.db, freshOrder!, settings, weekStart, [], now);
    expect(res.empty).toBeNull();
    if (res.empty !== null) throw new Error("expected grid");
    expect(res.weekDatesView.map((d) => ({ dateIso: d.dateIso, carriedBy: d.carriedBy }))).toEqual([
      { dateIso: weekStart, carriedBy: null },
      { dateIso: tue, carriedBy: weekStart },
    ]);
    expect(res.weekDatesView[1]!.lockNote).toContain("Monday");
    const monSabzi = res.grid.find((c) => c.dateIso === weekStart && c.slot === sabzi!.key)!;
    // Food-safety filter keeps non-veg dish out of veg order's picker.
    expect(monSabzi.dishes.map((d) => d.id)).toEqual([dVeg!.id]);
    expect(monSabzi).toMatchObject({ selectable: true, selectedDishId: dVeg!.id, isDefaulted: true, locked: false });
    const monRoti = res.grid.find((c) => c.dateIso === weekStart && c.slot === roti!.key)!;
    expect(monRoti).toMatchObject({ selectable: false, selectedDishId: dRoti!.id, isDefaulted: true });
  });
});

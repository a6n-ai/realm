import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { createMealResolveCache } from "../resolve-delivery-meal.d1";
import { ROW_CONCURRENCY, forLabelFor, resolveTripDay, swapsForDay, weekLoader } from "../trip-meals.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
// 2034-01-02 is a Monday.
const nextMonday = () => addDays("2034-01-02", 7 * (weeks += 1));

describe("trip-meals.d1", () => {
  it("weekLoader returns released weeks only and memoizes per weekStart + foodCategory", async () => {
    const k = tag();
    const mon = nextMonday();
    const draftMon = nextMonday();
    const [released, draft] = await h.db.insert(s.menuWeeks).values([
      { weekStart: mon, foodCategory: `fc_${k}`, status: "released", orderCutoff: 1000 },
      { weekStart: draftMon, foodCategory: `fc_${k}`, status: "draft", orderCutoff: 1000 },
    ] as never).returning();

    const load = weekLoader(h.db);
    const p1 = load(mon, `fc_${k}`, "tiffin");
    const p2 = load(addDays(mon, 2), `fc_${k}`, "tiffin");
    expect(p2).toBe(p1);
    expect(await p1).toEqual({ id: released!.id, publicId: released!.id, weekStart: mon });

    expect(await load(draftMon, `fc_${k}`, "tiffin")).toBeNull();
    expect(await load(mon, `other_${k}`, "tiffin")).toBeNull();
    void draft;
  });

  it("resolveTripDay resolves a carried day's dishes with day-specific swaps and cache", async () => {
    const k = tag();
    const { order, org } = await seedOrder(h.db, "active");
    const [sabzi, daal] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 1, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `daal_${k}`, label: "Dal", enabled: true, selectable: false, sortOrder: 2, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    ] as never).returning();
    await setPlans(h.db, sabzi!.id, [order.planId]);
    await setPlans(h.db, daal!.id, [order.planId]);

    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi", category: sabzi!.key, tuAmount: "1.00", sortOrder: 1 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Dal", category: daal!.key, tuAmount: "1.00", sortOrder: 2 },
    ] as never);
    await h.db.update(s.orders).set({ categoryCounts: { [sabzi!.key]: 1, [daal!.key]: 1 } }).where(eq(s.orders.id, order.id));

    const [dSabzi, dSabziPick, dDal] = await h.db.insert(s.dishes).values([
      { name: `Bhindi_${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Paneer_${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Tadka_${k}`, planId: order.planId, category: daal!.key },
    ] as never).returning();

    const mon = nextMonday();
    const tue = addDays(mon, 1);
    const [week] = await h.db.insert(s.menuWeeks).values({
      weekStart: mon, foodCategory: `fc_${k}`, status: "released", orderCutoff: 1000, organizationId: org.id,
    } as never).returning();
    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dSabzi!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dSabziPick!.id, isDefault: false, position: 2 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: daal!.id, dishId: dDal!.id, isDefault: true, position: 1 },
    ] as never);
    await h.db.insert(s.mealSelections).values({
      orderId: order.id, menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, personIndex: 1, pickIndex: 1, dishId: dSabziPick!.id,
    } as never);

    const tripOrder = { id: order.id, planId: order.planId, mealSizeId: order.mealSizeId, categoryCounts: { [sabzi!.key]: 1, [daal!.key]: 1 } };
    const cache = createMealResolveCache(h.db);

    const baseTue = await resolveTripDay(h.db, tripOrder, week!, tue, 1, [], cache);
    expect(baseTue.find((c) => c.category === sabzi!.key)!.picks[0]).toMatchObject({ dishId: dSabziPick!.id, isDefaulted: false });
    expect(baseTue.find((c) => c.category === daal!.key)!.quantity).toBe(1);

    const swappedTue = await resolveTripDay(
      h.db,
      tripOrder,
      week!,
      tue,
      1,
      [{ fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1 }],
      cache,
    );
    expect(swappedTue.find((c) => c.category === sabzi!.key)).toBeUndefined();
    expect(swappedTue.find((c) => c.category === daal!.key)!.quantity).toBe(2);
  });

  it("re-exports pure helpers swapsForDay, forLabelFor and ROW_CONCURRENCY", () => {
    expect(ROW_CONCURRENCY).toBe(6);
    const swaps = [
      { deliveryId: "dlv_1", forDate: null, id: "a" },
      { deliveryId: "dlv_1", forDate: "2034-01-03", id: "b" },
      { deliveryId: "dlv_2", forDate: "2034-01-02", id: "c" },
    ];
    expect(swapsForDay(swaps, { id: "dlv_1", deliveryDate: "2034-01-02" }, "2034-01-02").map((x) => x.id)).toEqual(["a"]);
    expect(swapsForDay(swaps, { id: "dlv_1", deliveryDate: "2034-01-02" }, "2034-01-03").map((x) => x.id)).toEqual(["b"]);

    expect(forLabelFor([], ["2034-01-02"], "2034-01-02", 0)).toBeNull();
    expect(forLabelFor([{ toEatDate: "2034-01-03", fromEatDate: "2034-01-01" }], ["2034-01-02", "2034-01-03"], "2034-01-03", 1)).toBe("For Tue · Extra · Jan 1");
  });
});

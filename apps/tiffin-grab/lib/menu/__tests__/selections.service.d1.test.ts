import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { MealRuleViolationError, WrongCategoryWeekError } from "@/lib/errors";
import * as mr from "../meal-rules.d1";
import * as menuSides from "../menu-sides.service.d1";
import { rowPlansForOrder, setSelection } from "../selections.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const NOW = Date.UTC(2035, 0, 1);

async function setup() {
  const k = tag();
  const { order, org } = await seedOrder(h.db, "active");
  const [otherPlan] = await h.db.insert(s.plans).values({ key: `nv${k}`, name: `Non-Veg ${k}`, foodCategory: "tiffin" } as never).returning();
  const [healthyPlan] = await h.db.insert(s.plans).values({ key: `hp${k}`, name: `Health ${k}`, foodCategory: "healthy", planType: "healthy" } as never).returning();
  const [sabzi, daal, roti] = await h.db.insert(s.dishCategories).values([
    { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 0 },
    { key: `daal_${k}`, label: "Daal", enabled: true, selectable: true, sortOrder: 1 },
    { key: `roti_${k}`, label: "Roti", enabled: true, selectable: false, sortOrder: 2 },
  ] as never).returning();
  await h.db.insert(s.categoryPlans).values([
    { categoryId: sabzi!.id, planId: order.planId },
    { categoryId: daal!.id, planId: order.planId },
    { categoryId: roti!.id, planId: order.planId },
  ] as never);
  await h.db.insert(s.mealSizeItems).values([
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi 1", category: sabzi!.key, role: "main", tuAmount: "1.50", sortOrder: 0 },
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi 2", category: sabzi!.key, role: "side_1", tuAmount: "1.00", sortOrder: 1 },
    { mealSizeId: order.mealSizeId, planId: order.planId, name: "Roti", category: roti!.key, role: "main", tuAmount: "1.00", sortOrder: 2 },
  ] as never);
  const [d1, d2, dDal, dOther, dHealthy] = await h.db.insert(s.dishes).values([
    { name: `Paneer ${k}`, planId: order.planId, category: sabzi!.key },
    { name: `Aloo ${k}`, planId: order.planId, category: sabzi!.key },
    { name: `Kali Dal ${k}`, planId: order.planId, category: daal!.key },
    { name: `Chicken ${k}`, planId: otherPlan!.id, category: sabzi!.key },
    { name: `Bowl ${k}`, planId: healthyPlan!.id, category: sabzi!.key },
  ] as never).returning();
  // One menu week per (weekStart, category) in a shared database: later worlds reuse it.
  const ensureWeek = async (foodCategory: "tiffin" | "healthy") => {
    await h.db.insert(s.menuWeeks).values({ weekStart: "2035-01-08", foodCategory, status: "released", orderCutoff: NOW + 100_000 } as never).onConflictDoNothing();
    const [w] = await h.db.select().from(s.menuWeeks).where(and(eq(s.menuWeeks.weekStart, "2035-01-08"), eq(s.menuWeeks.foodCategory, foodCategory)));
    return w;
  };
  const week = await ensureWeek("tiffin");
  const otherWeek = await ensureWeek("healthy");
  await h.db.insert(s.menuItems).values([
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: d1!.id, isDefault: true, position: 0 },
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: d2!.id, isDefault: false, position: 1 },
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: daal!.id, dishId: dDal!.id, isDefault: true, position: 0 },
    { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dOther!.id, isDefault: false, position: 2 },
  ] as never);
  const [dlv] = await h.db.insert(s.deliveries).values({
    orderId: order.id, organizationId: org.id, deliveryDate: "2035-01-08", status: "scheduled", cutoffAt: NOW + 60_000, tiffinUnits: 1,
  } as never).returning();
  const [freshOrder] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));
  return { k, order: freshOrder!, week: week!, otherWeek: otherWeek!, sabzi: sabzi!, daal: daal!, roti: roti!, d1: d1!, d2: d2!, dDal: dDal!, dOther: dOther!, dHealthy: dHealthy!, dlv: dlv!, otherPlan: otherPlan! };
}

describe("selections.service.d1", () => {
  it("saves picks, logs activity only on change, supports side picks, and validates guards", async () => {
    const w = await setup();

    await setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.d1.id, actorId: "usr_c", now: NOW });
    // Repeating same dish does not add another activity.
    await setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.d1.id, actorId: "usr_c", now: NOW + 1 });
    await setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.d2.id, actorId: "usr_c", now: NOW + 2 });

    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, w.order.id));
    expect(acts.map((a) => a.note)).toEqual([
      `2035-01-08 · Sabzi: Paneer ${w.k}`,
      `2035-01-08 · Sabzi: Paneer ${w.k} → Aloo ${w.k}`,
    ]);

    // Side pick (pickIndex 2 with side_1 -> daal) succeeds.
    await menuSides.setDefault(h.db, { category: w.sabzi.key, role: "side_1", source: w.daal.key });
    await setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 2, dishPublicId: w.dDal.id, now: NOW });

    // Error cases.
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.otherWeek, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, dishPublicId: w.d1.id, now: NOW })).rejects.toThrow(WrongCategoryWeekError);
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "tue", slot: w.sabzi.key, personIndex: 1, dishPublicId: w.d1.id, now: NOW })).rejects.toThrow(/isn.t part of your order/);
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.roti.key, personIndex: 1, dishPublicId: w.d1.id, now: NOW })).rejects.toThrow(/fixed/);
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.dOther.id, now: NOW })).rejects.toThrow(/does not match your plan/);
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 3, dishPublicId: w.d1.id, now: NOW })).rejects.toThrow(/Invalid pick/);
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.d1.id, now: NOW + 60_000 })).rejects.toThrow(/cutoff/);
  });

  it("enforces meal rules and custom/addon row plans", async () => {
    const w = await setup();
    await mr.saveRule(h.db, {
      name: `Limit ${w.k}`,
      scopePlanPublicId: w.order.planId,
      matchMode: "all",
      action: "forbid",
      conditions: [{ field: "dish", operator: "is", valuePublicIds: [w.d1.id] }],
    });
    await expect(setSelection(h.db, { order: w.order, menuWeek: w.week, dayOfWeek: "mon", slot: w.sabzi.key, personIndex: 1, pickIndex: 1, dishPublicId: w.d1.id, now: NOW })).rejects.toThrow(MealRuleViolationError);

    expect(await rowPlansForOrder(h.db, w.order)).toBeNull();
    await h.db.update(s.mealSizes).set({ custom: true }).where(eq(s.mealSizes.id, w.order.mealSizeId));
    const rp = await rowPlansForOrder(h.db, w.order);
    expect(rp?.get(w.sabzi.key)).toEqual([[w.order.planId], [w.order.planId]]);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { saveRule } from "../meal-rules.d1";
import {
  createMealResolveCache,
  resolveDeliveryMeal,
  resolveDeliveryMealsForWeek,
  resolvedMealsWeekKey,
  sideChoicesForWeek,
  validateSwapStack,
} from "../resolve-delivery-meal.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
let weeks = 0;
// 2033-01-03 is a Monday.
const nextMonday = () => addDays("2033-01-03", 7 * (weeks += 1));

describe("resolve-delivery-meal.d1", () => {
  it("resolves picks, exclusive max-TU defaults, deterministic position fallback, side rules, meal rules and cache", async () => {
    const k = tag();
    const { order, org } = await seedOrder(h.db, "active");
    const [vegPlan, jainPlan] = await h.db.insert(s.plans).values([
      { key: `veg_${k}`, name: "Veg" },
      { key: `jain_${k}`, name: "Jain" },
    ] as never).returning();

    const [sabzi, daal, rice] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 1, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `daal_${k}`, label: "Dal", enabled: true, selectable: false, sortOrder: 2, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `rice_${k}`, label: "Rice", enabled: true, selectable: false, sortOrder: 3, tuUnitType: "count", tuUnitSize: "1.00", tuUnitLabel: "unit" },
    ] as never).returning();
    for (const c of [sabzi!, daal!, rice!]) await setPlans(h.db, c.id, [order.planId, vegPlan!.id]);

    // Order is on non-veg `order.planId`, composing 12oz main (order.planId), 8oz side_1 (vegPlan), plus dal + rice.
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Main Sabzi", category: sabzi!.key, tuAmount: "1.50", sortOrder: 1, role: "main" },
      { mealSizeId: order.mealSizeId, planId: vegPlan!.id, name: "Side Sabzi", category: sabzi!.key, tuAmount: "1.00", sortOrder: 2, role: "side_1" },
      { mealSizeId: order.mealSizeId, planId: vegPlan!.id, name: "Dal", category: daal!.key, tuAmount: "1.00", sortOrder: 3, role: "main" },
      { mealSizeId: order.mealSizeId, planId: vegPlan!.id, name: "Rice", category: rice!.key, tuAmount: "1.00", sortOrder: 4, role: "main" },
    ] as never);

    const [paneer, chicken, bhindi, masoor, basmati, jainSabzi] = await h.db.insert(s.dishes).values([
      { name: `Paneer_${k}`, planId: vegPlan!.id, category: sabzi!.key },
      { name: `Chicken_${k}`, planId: order.planId, category: sabzi!.key },
      { name: `Bhindi_${k}`, planId: vegPlan!.id, category: sabzi!.key },
      { name: `Masoor_${k}`, planId: vegPlan!.id, category: daal!.key },
      { name: `Basmati_${k}`, planId: vegPlan!.id, category: rice!.key },
      { name: `Jain_${k}`, planId: jainPlan!.id, category: sabzi!.key },
    ] as never).returning();

    const weekStart = nextMonday();
    const [week] = await h.db.insert(s.menuWeeks).values({
      weekStart, foodCategory: `fc_${k}`, status: "released", orderCutoff: 1000, organizationId: org.id,
    } as never).returning();

    await h.db.insert(s.menuItems).values([
      // Monday: Paneer is default, Chicken is exclusive to order.planId, Bhindi is extra, Jain is ineligible.
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: paneer!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: chicken!.id, isDefault: false, position: 2 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: bhindi!.id, isDefault: false, position: 3 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: jainSabzi!.id, isDefault: false, position: 4 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: daal!.id, dishId: masoor!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: rice!.id, dishId: basmati!.id, isDefault: true, position: 1 },
      // Tuesday: no isDefault, lower position wins deterministically; no dal so side_1 falls back to sabzi.
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: bhindi!.id, isDefault: false, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: paneer!.id, isDefault: false, position: 2 },
    ] as never);

    await h.db.insert(s.menuDaySides).values({
      menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, role: "side_1", sourceCategoryId: daal!.id,
    } as never);

    // Person 1 picks Bhindi on pickIndex 2; pickIndex 1 defaults to exclusive Chicken.
    await h.db.insert(s.mealSelections).values({
      orderId: order.id, menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, personIndex: 1, pickIndex: 2, dishId: bhindi!.id,
    } as never);

    const mon = await resolveDeliveryMeal(h.db, order, week!, "mon", 1, null);
    expect(mon.find((c) => c.category === sabzi!.key)!.picks).toEqual([
      { dishId: chicken!.id, dishPublicId: chicken!.id, name: chicken!.name, isDefaulted: true },
      { dishId: bhindi!.id, dishPublicId: bhindi!.id, name: bhindi!.name, isDefaulted: false },
    ]);
    expect(mon.find((c) => c.category === rice!.key)).toMatchObject({ selectable: false, quantity: 1 });

    // Person 2 has no picks: pick 1 gets Chicken (exclusive max-TU), pick 2 gets Masoor Dal via side_1.
    const cache = createMealResolveCache(h.db);
    const p2 = await resolveDeliveryMeal(h.db, order, week!, "mon", 2, null, { cache });
    expect(p2.find((c) => c.category === sabzi!.key)!.picks.map((p) => p.name)).toEqual([chicken!.name, masoor!.name]);
    expect(await resolveDeliveryMeal(h.db, order, week!, "mon", 1, null, { cache })).toEqual(mon);

    // Side choices offer Masoor Dal only on pick 2.
    const choices = await sideChoicesForWeek(h.db, order, week!.id);
    expect(choices!("mon", sabzi!.key, 2).map((i) => i.name)).toEqual([masoor!.name]);
    expect(choices!("mon", sabzi!.key, 1)).toEqual([]);

    // Tuesday: no isDefault, position 1 (Bhindi) wins deterministically.
    const tue = await resolveDeliveryMeal(h.db, order, week!, "tue", 1, null);
    expect(tue.find((c) => c.category === sabzi!.key)!.picks.map((p) => p.name)).toEqual([bhindi!.name, bhindi!.name]);

    // Meal rule forbidding Chicken moves person 2's default off Chicken onto Paneer.
    await saveRule(h.db, {
      name: `No chicken ${k}`,
      scopePlanPublicId: order.planId,
      matchMode: "all",
      action: "forbid",
      conditions: [{ field: "dish", operator: "is", valuePublicIds: [chicken!.id] }],
    });
    const ruled = await resolveDeliveryMeal(h.db, order, week!, "mon", 2, null);
    expect(ruled.find((c) => c.category === sabzi!.key)!.picks[0]!.name).toBe(paneer!.name);
  });

  it("batches a week with carrying trips, forDate swaps, omitSwapPublicIds, add-ons and validateSwapStack", async () => {
    const k = tag();
    const { order, org } = await seedOrder(h.db, "active");
    const [vegPlan] = await h.db.insert(s.plans).values({ key: `v_${k}`, name: "Veg" } as never).returning();
    const [sabzi, daal] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, selectable: true, sortOrder: 1, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `daal_${k}`, label: "Dal", enabled: true, selectable: true, sortOrder: 2, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    ] as never).returning();
    for (const c of [sabzi!, daal!]) await setPlans(h.db, c.id, [order.planId, vegPlan!.id]);

    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Sabzi", category: sabzi!.key, tuAmount: "1.50", sortOrder: 1 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Dal", category: daal!.key, tuAmount: "1.00", sortOrder: 2 },
    ] as never);

    // Add-on on vegPlan adds 1 veg sabzi slot.
    await h.db.insert(s.orderAddons).values({
      orderId: order.id, addonKey: `adn_${k}`, addonName: "Veg Sabzi", category: sabzi!.key, planId: vegPlan!.id,
      tuAmount: "1.00", pricePerTiffin: "2.00", qty: 1, amount: "2.00",
    } as never);

    const [dSabzi, dVegSabzi, dDal] = await h.db.insert(s.dishes).values([
      { name: `MainS_${k}`, planId: order.planId, category: sabzi!.key },
      { name: `VegS_${k}`, planId: vegPlan!.id, category: sabzi!.key },
      { name: `DalD_${k}`, planId: order.planId, category: daal!.key },
    ] as never).returning();

    const weekStart = nextMonday();
    const tueDate = addDays(weekStart, 1);
    const [week] = await h.db.insert(s.menuWeeks).values({
      weekStart, foodCategory: `fc_${k}`, status: "released", orderCutoff: 1000, organizationId: org.id,
    } as never).returning();
    await h.db.insert(s.menuItems).values([
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dSabzi!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: sabzi!.id, dishId: dVegSabzi!.id, isDefault: false, position: 2 },
      { menuWeekId: week!.id, dayOfWeek: "mon", categoryId: daal!.id, dishId: dDal!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dSabzi!.id, isDefault: true, position: 1 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, dishId: dVegSabzi!.id, isDefault: false, position: 2 },
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: daal!.id, dishId: dDal!.id, isDefault: true, position: 1 },
    ] as never);

    // Monday trip carries both Monday and Tuesday.
    const [monTrip] = await h.db.insert(s.deliveries).values({
      orderId: order.id, organizationId: org.id, deliveryDate: weekStart, cutoffAt: Date.UTC(2035, 0, 1),
      coversDates: [weekStart, tueDate], tiffinUnits: 2,
    } as never).returning();

    const [monSwap, tueSwap] = await h.db.insert(s.deliveryCategorySwaps).values([
      { deliveryId: monTrip!.id, fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1, fromRow: 0, forDate: null },
      { deliveryId: monTrip!.id, fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1, fromRow: 0, forDate: tueDate },
    ] as never).returning();

    const rowPlansByDay = new Map();
    const swapsByDay = new Map();
    const resolved = await resolveDeliveryMealsForWeek(h.db, order, week!, 1, [tueSwap!.id], rowPlansByDay, swapsByDay);

    // Monday swap took the main sabzi row (0), leaving only the veg add-on sabzi (1) + 2 dal picks.
    const monMeal = resolved.get(resolvedMealsWeekKey("mon", 1))!;
    expect(monMeal.find((c) => c.category === sabzi!.key)!.picks.map((p) => p.name)).toEqual([dVegSabzi!.name]);
    expect(monMeal.find((c) => c.category === daal!.key)!.quantity).toBe(2);
    expect(swapsByDay.get("mon")).toHaveLength(1);
    expect(swapsByDay.get("mon")![0]!.fromCategory).toBe(sabzi!.key);

    // Tuesday's swap was omitted via omitSwapPublicIds: keeps 2 sabzi picks (main + veg add-on) and 1 dal.
    const tueMeal = resolved.get(resolvedMealsWeekKey("tue", 1))!;
    expect(tueMeal.find((c) => c.category === sabzi!.key)!.picks.map((p) => p.name)).toEqual([dSabzi!.name, dVegSabzi!.name]);
    expect(tueMeal.find((c) => c.category === daal!.key)!.quantity).toBe(1);
    expect(swapsByDay.get("tue")).toEqual([]);
    expect(rowPlansByDay.get("mon")?.get(sabzi!.key)).toEqual([[vegPlan!.id]]);

    // Single-day lookup with deliveryId respects forDate.
    const tueSingle = await resolveDeliveryMeal(h.db, order, week!, "tue", 1, monTrip!.id, { forDate: tueDate });
    expect(tueSingle.find((c) => c.category === daal!.key)!.quantity).toBe(2);
    expect(monSwap!.id).toBeTruthy();

    expect(validateSwapStack({ [sabzi!.key]: 1 }, [], { fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1 })).toEqual({ ok: true });
    expect(validateSwapStack({ [sabzi!.key]: 1 }, [{ fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1 }], { fromCategory: sabzi!.key, toCategory: daal!.key, qtyFrom: 1, qtyTo: 1 })).toMatchObject({ ok: false });
  });
});

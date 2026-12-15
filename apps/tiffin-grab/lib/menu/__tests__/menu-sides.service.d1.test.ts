import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import * as menuSides from "../menu-sides.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("menu-sides.service.d1", () => {
  it("lists side slots for active standard meals and manages defaults and per-day overrides", async () => {
    const k = tag();
    const { order } = await seedOrder(h.db, "active");
    const [sabzi, daal] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
      { key: `daal_${k}`, label: "Daal", enabled: true, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" },
    ] as never).returning();
    const [customSize] = await h.db.insert(s.mealSizes).values({ key: `cus_${k}`, name: "Custom", planId: order.planId, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", custom: true } as never).returning();
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Main", category: sabzi!.key, role: "main", tuAmount: "1.50", sortOrder: 0 },
      { mealSizeId: order.mealSizeId, planId: order.planId, name: "Side", category: sabzi!.key, role: "side_1", tuAmount: "1.00", sortOrder: 1 },
      { mealSizeId: customSize!.id, planId: order.planId, name: "Custom Side", category: sabzi!.key, role: "side_2", tuAmount: "1.00", sortOrder: 1 },
    ] as never);

    const [dish] = await h.db.insert(s.dishes).values({ name: `Chana ${k}`, planId: order.planId, category: daal!.key } as never).returning();
    const [week] = await h.db.insert(s.menuWeeks).values({ weekStart: `2034-01-02`, foodCategory: `fc_${k}`, status: "draft", orderCutoff: 1000 } as never).returning();

    await menuSides.setDefault(h.db, { category: sabzi!.key, role: "side_1", source: daal!.key }, "usr_1", 100);
    const slots = (await menuSides.sideSlots(h.db)).filter((x) => x.category === sabzi!.key);
    expect(slots).toEqual([{ category: sabzi!.key, categoryLabel: "Sabzi", role: "side_1", meals: ["Size (8oz)"], defaultSource: daal!.key }]);

    // Update default, then clear it.
    await menuSides.setDefault(h.db, { category: sabzi!.key, role: "side_1", source: sabzi!.key }, "usr_1", 200);
    expect((await menuSides.sideSlots(h.db)).find((x) => x.category === sabzi!.key)!.defaultSource).toBe(sabzi!.key);
    await menuSides.setDefault(h.db, { category: sabzi!.key, role: "side_1", source: null });
    expect((await menuSides.sideSlots(h.db)).find((x) => x.category === sabzi!.key)!.defaultSource).toBeNull();

    // Per-day category override, then dish override, then clear.
    await menuSides.setDay(h.db, { weekId: week!.id, day: "mon", category: sabzi!.key, role: "side_1", value: { kind: "category", key: daal!.key } }, "usr_1", 300);
    expect(await menuSides.daySides(h.db, week!.id)).toEqual([{ day: "mon", category: sabzi!.key, role: "side_1", source: { kind: "category", key: daal!.key } }]);

    await menuSides.setDay(h.db, { weekId: week!.id, day: "mon", category: sabzi!.key, role: "side_1", value: { kind: "dish", dishPublicId: dish!.id } }, "usr_1", 400);
    expect(await menuSides.daySides(h.db, week!.id)).toEqual([{ day: "mon", category: sabzi!.key, role: "side_1", source: { kind: "dish", dishPublicId: dish!.id } }]);

    await menuSides.setDay(h.db, { weekId: week!.id, day: "mon", category: sabzi!.key, role: "side_1", value: null });
    expect(await menuSides.daySides(h.db, week!.id)).toEqual([]);

    await expect(menuSides.setDay(h.db, { weekId: "mnw_nope", day: "mon", category: sabzi!.key, role: "side_1", value: null })).rejects.toThrow(/Week not found/);
    await expect(menuSides.setDay(h.db, { weekId: week!.id, day: "mon", category: sabzi!.key, role: "side_1", value: { kind: "dish", dishPublicId: "dsh_nope" } })).rejects.toThrow(/Dish not found/);
    await expect(menuSides.setDefault(h.db, { category: "nope", role: "side_1", source: null })).rejects.toThrow(/Unknown category/);
  });
});

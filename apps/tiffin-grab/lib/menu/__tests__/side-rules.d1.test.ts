import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { loadSideRules, sideKey, sideOptions, sideRulesForDay } from "../side-rules.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("side-rules.d1", () => {
  it("loads standing defaults and day overrides (source category and fixed dish) for a week", async () => {
    const k = tag();
    const [veg, other] = await h.db.insert(s.plans).values([
      { key: `v_${k}`, name: "Veg" },
      { key: `o_${k}`, name: "Other" },
    ] as never).returning();
    const [sabzi, daal, raita] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true },
      { key: `daal_${k}`, label: "Daal", enabled: true },
      { key: `raita_${k}`, label: "Raita", enabled: true },
    ] as never).returning();
    const [fixedDish, daalDish, otherDish] = await h.db.insert(s.dishes).values([
      { name: `Toor_${k}`, planId: veg!.id, category: daal!.key },
      { name: `Masoor_${k}`, planId: veg!.id, category: daal!.key },
      { name: `OtherDal_${k}`, planId: other!.id, category: daal!.key },
    ] as never).returning();

    const [week, otherWeek] = await h.db.insert(s.menuWeeks).values([
      { weekStart: `2032-01-${String((n % 20) + 10)}`, foodCategory: `fc_${k}`, orderCutoff: 1000 },
      { weekStart: `2032-02-${String((n % 20) + 10)}`, foodCategory: `fc_${k}`, orderCutoff: 1000 },
    ] as never).returning();

    await h.db.insert(s.menuSideDefaults).values({
      categoryId: sabzi!.id, role: "side_1", sourceCategoryId: daal!.id,
    } as never);
    await h.db.insert(s.menuDaySides).values([
      { menuWeekId: week!.id, dayOfWeek: "tue", categoryId: sabzi!.id, role: "side_1", sourceCategoryId: raita!.id },
      { menuWeekId: week!.id, dayOfWeek: "wed", categoryId: sabzi!.id, role: "side_1", dishId: fixedDish!.id },
      // Override on another week must not leak into `week`.
      { menuWeekId: otherWeek!.id, dayOfWeek: "mon", categoryId: sabzi!.id, role: "side_1", sourceCategoryId: raita!.id },
    ] as never);

    const rules = await loadSideRules(h.db, week!.id);
    expect(sideRulesForDay(rules, "mon").get(sideKey(sabzi!.key, "side_1"))).toEqual({ sourceCategory: daal!.key });
    expect(sideRulesForDay(rules, "tue").get(sideKey(sabzi!.key, "side_1"))).toEqual({ sourceCategory: raita!.key });
    expect(sideRulesForDay(rules, "wed").get(sideKey(sabzi!.key, "side_1"))).toEqual({
      dish: { slot: sabzi!.key, dishId: fixedDish!.id, isDefault: true, name: fixedDish!.name, publicId: fixedDish!.id, planId: veg!.id },
    });

    const dayItems = [
      { slot: daal!.key, dishId: daalDish!.id, isDefault: true, name: daalDish!.name, publicId: daalDish!.id, planId: veg!.id },
      { slot: daal!.key, dishId: otherDish!.id, isDefault: false, name: otherDish!.name, publicId: otherDish!.id, planId: other!.id },
    ];
    expect(sideOptions(sideRulesForDay(rules, "mon").get(sideKey(sabzi!.key, "side_1")), dayItems, new Set([daalDish!.id])).map((i) => i.name)).toEqual([daalDish!.name]);
    expect(sideOptions(sideRulesForDay(rules, "wed").get(sideKey(sabzi!.key, "side_1")), dayItems, new Set()).map((i) => i.name)).toEqual([fixedDish!.name]);
  });
});

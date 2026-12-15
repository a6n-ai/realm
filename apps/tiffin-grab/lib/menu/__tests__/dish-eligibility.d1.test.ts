import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { allowedDishIdsForMealSize, dishIdsForPlan, exclusiveDishIdsForPlan } from "../dish-eligibility.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("dish-eligibility.d1", () => {
  it("returns plan dishes and unions dishes across all plans a meal size composes", async () => {
    const k = tag();
    const [veg, nv, jain] = await h.db.insert(s.plans).values([
      { key: `v_${k}`, name: "Veg" },
      { key: `nv_${k}`, name: "NV" },
      { key: `j_${k}`, name: "Jain" },
    ] as never).returning();

    const [dVeg, dNv, dJain] = await h.db.insert(s.dishes).values([
      { name: `Paneer_${k}`, planId: veg!.id, category: "sabzi" },
      { name: `Chicken_${k}`, planId: nv!.id, category: "sabzi" },
      { name: `JainDal_${k}`, planId: jain!.id, category: "daal" },
    ] as never).returning();

    const [size] = await h.db.insert(s.mealSizes).values({
      key: `msz_${k}`, name: "NV Box", planId: nv!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00",
    } as never).returning();
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: size!.id, planId: nv!.id, name: "Main", category: "sabzi", sortOrder: 0 },
      { mealSizeId: size!.id, planId: veg!.id, name: "VegSide", category: "sabzi", sortOrder: 1 },
      { mealSizeId: size!.id, planId: veg!.id, name: "Dal", category: "daal", sortOrder: 2 },
    ] as never);

    expect(await dishIdsForPlan(h.db, veg!.id)).toEqual(new Set([dVeg!.id]));
    expect(await exclusiveDishIdsForPlan(h.db, nv!.id)).toEqual(new Set([dNv!.id]));
    expect(await dishIdsForPlan(h.db, `pln_none_${k}`)).toEqual(new Set());

    const allowed = await allowedDishIdsForMealSize(h.db, size!.id);
    expect(allowed).toEqual(new Set([dVeg!.id, dNv!.id]));
    expect(allowed.has(dJain!.id)).toBe(false);

    const memo = vi.fn((pid: string) => dishIdsForPlan(h.db, pid));
    expect(await allowedDishIdsForMealSize(h.db, size!.id, memo)).toEqual(new Set([dVeg!.id, dNv!.id]));
    expect(memo).toHaveBeenCalledTimes(2);
  });
});

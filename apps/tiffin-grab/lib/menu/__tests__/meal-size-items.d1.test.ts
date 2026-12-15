import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { loadMealSizeItems, tuSlotsByCategory } from "../meal-size-items.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("meal-size-items.d1", () => {
  it("loads items for one or many meal sizes in sortOrder, parses decimals, and chunks past 100 ids", async () => {
    const k = tag();
    const [plan] = await h.db.insert(s.plans).values({ key: `p_${k}`, name: "Plan" } as never).returning();
    const [sizeA, sizeB] = await h.db.insert(s.mealSizes).values([
      { key: `sa_${k}`, name: "A", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" },
      { key: `sb_${k}`, name: "B", planId: plan!.id, tier: "premium", kcalMin: 1, kcalMax: 2, basePrice: "12.00" },
    ] as never).returning();

    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: sizeA!.id, planId: plan!.id, name: "Side", category: "sabzi", tuAmount: "1.00", maxTuAmount: "2.50", sortOrder: 2, role: "side_1" },
      { mealSizeId: sizeA!.id, planId: plan!.id, name: "Main", category: "sabzi", tuAmount: "1.50", maxTuAmount: null, sortOrder: 1, role: "main" },
      { mealSizeId: sizeB!.id, planId: plan!.id, name: "Dal", category: "daal", tuAmount: "1.00", maxTuAmount: null, sortOrder: 0, role: "main" },
    ] as never);

    expect(await loadMealSizeItems(h.db, [])).toEqual([]);

    const one = await loadMealSizeItems(h.db, sizeA!.id);
    expect(one).toEqual([
      { mealSizeId: sizeA!.id, planId: plan!.id, category: "sabzi", tuAmount: 1.5, maxTuAmount: null, sortOrder: 1, role: "main" },
      { mealSizeId: sizeA!.id, planId: plan!.id, category: "sabzi", tuAmount: 1, maxTuAmount: 2.5, sortOrder: 2, role: "side_1" },
    ]);
    expect(tuSlotsByCategory(one).get("sabzi")).toEqual([1.5, 1]);

    const manyIds = [sizeA!.id, ...Array.from({ length: 120 }, (_, i) => `msz_fake_${k}_${i}`), sizeB!.id];
    const many = await loadMealSizeItems(h.db, manyIds);
    expect(many.map((r) => [r.mealSizeId, r.sortOrder])).toEqual([
      [sizeB!.id, 0],
      [sizeA!.id, 1],
      [sizeA!.id, 2],
    ]);
  });
});

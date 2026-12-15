import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { mealSizeFacts } from "../meal-size-facts.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("meal-size-facts.d1", () => {
  it("returns null for unknown size and resolves custom, allowedDays and servesWeekends", async () => {
    const k = tag();
    expect(await mealSizeFacts(h.db, `msz_missing_${k}`)).toBeNull();

    const [plan] = await h.db.insert(s.plans).values({ key: `p_${k}`, name: "Plan" } as never).returning();
    const [wkdayCat, wkendCat] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", weekend: false },
      { key: `sweet_${k}`, label: "Sweet", weekend: true },
    ] as never).returning();
    const [std, custom] = await h.db.insert(s.mealSizes).values([
      { key: `std_${k}`, name: "Std", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", custom: false, allowedDays: [] },
      { key: `cst_${k}`, name: "Custom", planId: plan!.id, tier: "premium", kcalMin: 1, kcalMax: 2, basePrice: "15.00", custom: true, allowedDays: ["mon", "wed", "fri"] },
    ] as never).returning();

    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: std!.id, planId: plan!.id, name: "S", category: wkdayCat!.key, sortOrder: 0 },
      { mealSizeId: custom!.id, planId: plan!.id, name: "Sw", category: wkendCat!.key, sortOrder: 0 },
    ] as never);

    expect(await mealSizeFacts(h.db, std!.id)).toEqual({
      planId: plan!.id,
      custom: false,
      allowedDays: null,
      servesWeekends: false,
    });
    expect(await mealSizeFacts(h.db, custom!.id)).toEqual({
      planId: plan!.id,
      custom: true,
      allowedDays: ["mon", "wed", "fri"],
      servesWeekends: true,
    });
  });
});

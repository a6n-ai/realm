import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { mealSizeAllowedDays, mealSizeServesWeekends } from "../weekend-dish.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("weekend-dish.d1", () => {
  it("detects whether a meal size includes a weekend dish category", async () => {
    const [plan] = await h.db.insert(s.plans).values({ key: "wd_plan", name: "WD Plan" } as never).returning();
    await h.db.insert(s.dishCategories).values([
      { key: "wd_sabzi", label: "Sabzi", weekend: false },
      { key: "wd_special", label: "Special", weekend: true },
    ] as never);
    const [wkndSize, weekdaySize, emptySize] = await h.db.insert(s.mealSizes).values([
      { key: "wd_ms1", name: "Weekend", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", allowedDays: ["mon", "fri"] },
      { key: "wd_ms2", name: "Weekday", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", allowedDays: [] },
      { key: "wd_ms3", name: "Empty", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", allowedDays: null },
    ] as never).returning();
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: wkndSize!.id, name: "S1", category: "wd_sabzi", planId: plan!.id },
      { mealSizeId: wkndSize!.id, name: "S2", category: "wd_special", planId: plan!.id },
      { mealSizeId: weekdaySize!.id, name: "S3", category: "wd_sabzi", planId: plan!.id },
    ] as never);

    expect(await mealSizeServesWeekends(h.db, wkndSize!.id)).toBe(true);
    expect(await mealSizeServesWeekends(h.db, weekdaySize!.id)).toBe(false);
    expect(await mealSizeServesWeekends(h.db, emptySize!.id)).toBe(false);

    expect(await mealSizeAllowedDays(h.db, wkndSize!.id)).toEqual(["mon", "fri"]);
    expect(await mealSizeAllowedDays(h.db, weekdaySize!.id)).toBeNull();
    expect(await mealSizeAllowedDays(h.db, emptySize!.id)).toBeNull();
    expect(await mealSizeAllowedDays(h.db, "msz_missing")).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { catalogResourcePageData, trialSettingsPageData } from "../catalog.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgA: string;
let orgB: string;
let planId: string;
let freqId: string;

beforeAll(async () => {
  h = await openD1();
  const [oa, ob] = await h.db.insert(s.organization).values([{ name: "A", clientCode: "OA" }, { name: "B", clientCode: "OB" }] as never).returning();
  orgA = oa!.id;
  orgB = ob!.id;
  const [plan] = await h.db.insert(s.plans).values({ key: "veg", name: "Veg", foodCategory: "tiffin" } as never).returning();
  planId = plan!.id;
  await h.db.insert(s.mealSizes).values([
    { key: "reg", name: "Regular", planId, tier: "medium", kcalMin: 500, kcalMax: 700, basePrice: "12.00" },
    { key: "cust", name: "Custom", planId, tier: "medium", kcalMin: 500, kcalMax: 700, basePrice: "15.00", custom: true },
  ] as never);
  const [frq] = await h.db
    .insert(s.deliveryFrequencies)
    .values({ key: "mf", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin", organizationId: orgA } as never)
    .returning();
  freqId = frq!.id;
  await h.db.insert(s.trialSettings).values({ deliveryFrequencyId: freqId, maxDays: 3, foodCategory: "tiffin", organizationId: orgA } as never);
});

afterAll(async () => {
  await h.close();
});

describe("catalog.page-data.d1", () => {
  it("lists catalog resources with hooks, excludes custom meal sizes, and handles unknown resource", async () => {
    expect(await catalogResourcePageData(h.db, "all", "unknown", {}, { timezone: "America/Toronto", currency: "CAD" })).toBeNull();

    const sizes = await catalogResourcePageData(h.db, "all", "meal-sizes", {}, { timezone: "America/Toronto", currency: "CAD" });
    expect(sizes!.rows.map((r) => r.name)).toEqual(["Regular"]);
    expect(sizes!.discountCtx?.kind).toBe("meal_size");
  });

  it("loads trial settings scoped to visible org and fails closed on hidden or empty scope", async () => {
    const res = await trialSettingsPageData(h.db, [orgA], orgA, { minTiffinsPerWeek: 2, maxTiffinsPerWeek: 5 });
    const tiffin = res.forms.find((f) => f.category.key === "tiffin");
    expect(tiffin?.value).toMatchObject({ frequencyKey: "mf", maxDays: 3 });

    expect((await trialSettingsPageData(h.db, [orgA], orgB, { minTiffinsPerWeek: 2, maxTiffinsPerWeek: 5 })).forms).toEqual([]);
    expect((await trialSettingsPageData(h.db, [], orgA, { minTiffinsPerWeek: 2, maxTiffinsPerWeek: 5 })).forms).toEqual([]);
  });
});

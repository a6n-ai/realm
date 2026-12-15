import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  discountsPageData,
  mealRulesPageData,
  swapRulesPageData,
  tiffinsPerWeekPageData,
} from "../catalog-rules.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgA: string;
let orgB: string;
let planId: string;

beforeAll(async () => {
  h = await openD1();
  const [oa, ob] = await h.db.insert(s.organization).values([{ name: "A", clientCode: "OA" }, { name: "B", clientCode: "OB" }] as never).returning();
  orgA = oa!.id;
  orgB = ob!.id;
  const [plan] = await h.db.insert(s.plans).values({ key: "veg", name: "Veg", foodCategory: "tiffin" } as never).returning();
  planId = plan!.id;
  const [c1, c2] = await h.db
    .insert(s.dishCategories)
    .values([{ key: "sabzi", label: "Sabzi", enabled: true }, { key: "dal", label: "Dal", enabled: true }] as never)
    .returning();
  await h.db.insert(s.categoryPlans).values([{ categoryId: c1!.id, planId }, { categoryId: c2!.id, planId }] as never);
  await h.db.insert(s.categorySwapPairs).values({ fromCategoryId: c1!.id, toCategoryId: c2!.id, planId: null } as never);
  await h.db.insert(s.discounts).values([
    { key: "shared_d", name: "Shared 10%", kind: "duration", foodCategory: "tiffin", percent: "10.00" },
    { key: "orgb_d", name: "Secret OrgB", kind: "duration", foodCategory: "tiffin", percent: "20.00", organizationId: orgB },
  ] as never);
  await h.db.insert(s.coupons).values({
    code: "SAVE5",
    kind: "fixed",
    name: "Save 5",
    valueAmount: "5.00",
    active: true,
    organizationId: orgA,
  } as never);
  const [rule] = await h.db
    .insert(s.mealRules)
    .values({ name: "One Sabzi", scopePlanId: planId, matchMode: "all", action: "max_qualifying", actionValue: 1, enabled: true } as never)
    .returning();
  await h.db.insert(s.mealRuleConditions).values({ ruleId: rule!.id, field: "category", operator: "is", valueKeys: ["sabzi"] } as never);
});

afterAll(async () => {
  await h.close();
});

describe("catalog-rules.page-data.d1", () => {
  it("loads discounts, gates coupons on discount:read, and scopes org rows", async () => {
    expect(tiffinsPerWeekPageData({ minTiffinsPerWeek: 3, maxTiffinsPerWeek: 7 })).toEqual({ min: 3, max: 7 });

    const withCoupons = await discountsPageData(h.db, [orgA], true, { currency: "CAD", timezone: "America/Toronto", maxDiscountPct: 25 });
    expect(withCoupons.rows.map((r) => r.id).length).toBe(2);
    expect(withCoupons.rows.some((r) => r.value.includes("10%"))).toBe(true);

    const noCoupons = await discountsPageData(h.db, [orgA], false, { currency: "CAD", timezone: "America/Toronto", maxDiscountPct: 25 });
    expect(noCoupons.rows.length).toBe(1);

    expect((await discountsPageData(h.db, [], true, { currency: "CAD", timezone: "America/Toronto", maxDiscountPct: 25 })).rows).toEqual([]);
  });

  it("loads swap rules and meal rules with generated sentences", async () => {
    const swaps = await swapRulesPageData(h.db, [orgA]);
    expect(swaps.pairs.length).toBe(1);

    const rules = await mealRulesPageData(h.db, [orgA]);
    expect(rules.rules.length).toBe(1);
    expect(rules.rules[0]!.scopeLabel).toBe("Veg · Any meal size");
    expect(rules.rules[0]!.sentence.toLowerCase()).toContain("sabzi");

    expect((await mealRulesPageData(h.db, [])).rules).toEqual([]);
  });
});

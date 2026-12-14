import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import * as dc from "../dish-categories.d1";
import * as mr from "../meal-rules.d1";
import type { RuleInput } from "../meal-rule-input";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

async function world() {
  const { order } = await seedOrder(h.db, "active");
  const k = tag();
  const [plan2] = await h.db.insert(s.plans).values({ key: `q${k}`, name: `Veg ${k}` } as never).returning();
  const cat = (await h.db.insert(s.dishCategories).values({ key: `curry_${k}`, label: "Curry", enabled: true } as never).returning())[0]!;
  await dc.setPlans(h.db, cat.id, [order.planId, plan2!.id]);
  const [dish] = await h.db.insert(s.dishes).values({ name: `Paneer ${k}`, planId: plan2!.id, category: cat.key } as never).returning();
  return { plan: order.planId, plan2: plan2!.id, size: order.mealSizeId, cat: cat.key, dish: dish!.id, k };
}
const rule = (w: Awaited<ReturnType<typeof world>>, over: Partial<RuleInput> = {}): RuleInput => ({
  name: ` One veg curry ${w.k} `, description: "  d  ", scopePlanPublicId: w.plan, matchMode: "all", action: "max_qualifying", actionValue: 1,
  conditions: [{ field: "category", operator: "is", valueKeys: [w.cat] }, { field: "dish_plan", operator: "is_one_of", valuePublicIds: [w.plan2] }],
  ...over,
});
const conds = (id: string) => h.db.select().from(s.mealRuleConditions).where(eq(s.mealRuleConditions.ruleId, id));

describe("builder rules", () => {
  it("saves, lists with resolved labels, replaces conditions on edit, and scopes to the order", async () => {
    const w = await world();
    const evict = vi.fn(async () => {});
    const { publicId } = await mr.saveRule(h.db, rule(w), undefined, { evict });
    expect(evict).toHaveBeenCalledTimes(1);
    const row = (await h.db.select().from(s.mealRules).where(eq(s.mealRules.id, publicId)))[0]!;
    expect(row).toMatchObject({ name: `One veg curry ${w.k}`, description: "d", scopePlanId: w.plan, actionValue: 1, enabled: true });
    expect(await conds(publicId)).toHaveLength(2);

    const listed = (await mr.listBuilderRules(h.db)).find((r) => r.publicId === publicId)!;
    expect(listed).toMatchObject({ scopePlanName: "Plan", scopeMealSizePublicId: null, matchMode: "all", action: "max_qualifying" });
    expect(listed.conditions[1]!.values).toEqual([{ publicId: w.plan2, label: `Veg ${w.k}` }]);
    expect(listed.conditions[0]!.valueKeys).toEqual([w.cat]);

    expect((await mr.listEnabledForOrder(h.db, { planId: w.plan, mealSizeId: w.size })).map((r) => r.publicId)).toContain(publicId);
    expect((await mr.listEnabledForOrder(h.db, { planId: w.plan2 })).map((r) => r.publicId)).not.toContain(publicId);
    const mine = (await mr.enabledRules(h.db)).find((r) => r.publicId === publicId)!;
    expect(mine.conditions[1]).toMatchObject({ field: "dish_plan", valueIds: [w.plan2] });

    await mr.saveRule(h.db, rule(w, { name: "Renamed", enabled: false, scopePlanPublicId: null, conditions: [{ field: "dish", operator: "is", valuePublicIds: [w.dish] }, { field: "dish_name", operator: "contains", valueText: " paneer " }] }), publicId, { evict });
    expect(await conds(publicId)).toHaveLength(2);
    expect((await conds(publicId)).map((c) => c.valueText ?? c.valueIds)).toEqual(expect.arrayContaining([[w.dish], "paneer"]));
    expect((await mr.enabledRules(h.db)).map((r) => r.publicId)).not.toContain(publicId);
    expect((await mr.listBuilderRules(h.db)).find((r) => r.publicId === publicId)).toMatchObject({ name: "Renamed", enabled: false, scopePlanPublicId: null });
  });

  it("a custom meal size gets no rules", async () => {
    const w = await world();
    const { publicId } = await mr.saveRule(h.db, rule(w, { scopePlanPublicId: null }));
    await h.db.update(s.mealSizes).set({ custom: true }).where(eq(s.mealSizes.id, w.size));
    expect(await mr.listEnabledForOrder(h.db, { planId: w.plan, mealSizeId: w.size })).toEqual([]);
    expect(await mr.listEnabledForOrder(h.db, { planId: w.plan, mealSizeId: w.size, custom: false })).not.toEqual([]);
    expect((await mr.listEnabledForOrder(h.db, { planId: w.plan })).map((r) => r.publicId)).toContain(publicId);
  });

  it("refuses a bad reference with nothing written, and editing a rule that is gone", async () => {
    const w = await world();
    const before = (await h.db.select().from(s.mealRules)).length;
    await expect(mr.saveRule(h.db, rule(w, { scopePlanPublicId: "pln_nope" }))).rejects.toThrow(/Plan not found/);
    await expect(mr.saveRule(h.db, rule(w, { scopeMealSizePublicId: "msz_nope" }))).rejects.toThrow(/Meal size not found/);
    await expect(mr.saveRule(h.db, rule(w, { conditions: [{ field: "category", operator: "is", valueKeys: ["zzz"] }] }))).rejects.toThrow(/zzz/);
    await expect(mr.saveRule(h.db, rule(w, { conditions: [{ field: "dish", operator: "is", valuePublicIds: ["dsh_nope"] }] }))).rejects.toThrow(/dish no longer exists/);
    await expect(mr.saveRule(h.db, rule(w, { conditions: [{ field: "dish_plan", operator: "is", valuePublicIds: ["pln_nope"] }] }))).rejects.toThrow(/diet no longer exists/);
    await expect(mr.saveRule(h.db, rule(w, { name: " " }))).rejects.toThrow(/name/);
    await expect(mr.saveRule(h.db, rule(w), "mlr_gone")).rejects.toThrow(/Meal rule not found/);
    expect((await h.db.select().from(s.mealRules)).length).toBe(before);
    expect(await h.db.select().from(s.mealRuleConditions).where(eq(s.mealRuleConditions.ruleId, "mlr_gone"))).toEqual([]);
  });

  it("a dangling dish reads as (deleted)", async () => {
    const w = await world();
    const { publicId } = await mr.saveRule(h.db, rule(w, { conditions: [{ field: "dish", operator: "is", valuePublicIds: [w.dish] }] }));
    await h.db.delete(s.dishes).where(eq(s.dishes.id, w.dish));
    expect((await mr.listBuilderRules(h.db)).find((r) => r.publicId === publicId)!.conditions[0]!.values).toEqual([{ publicId: "", label: "(deleted)" }]);
  });
});

describe("legacy plan rules", () => {
  it("upserts one row per (plan, category), writes both shapes, updates, toggles and deletes with its conditions", async () => {
    const w = await world();
    const evict = vi.fn(async () => {});
    const { publicId } = await mr.upsertByPlanPublicId(h.db, { planPublicId: w.plan2, categoryKey: w.cat, condition: "exclusive_to_plan", maxCount: 1 }, { evict });
    expect(await h.db.select().from(s.mealRules).where(eq(s.mealRules.id, publicId))).toEqual([expect.objectContaining({ planId: w.plan2, categoryKey: w.cat, maxCount: 1, scopePlanId: w.plan2, action: "max_qualifying", actionValue: 1, enabled: true })]);
    expect((await conds(publicId)).map((c) => c.field).sort()).toEqual(["category", "dish_plan"]);
    expect((await mr.listAll(h.db)).find((r) => r.publicId === publicId)).toMatchObject({ planPublicId: w.plan2, planName: `Veg ${w.k}`, categoryKey: w.cat, maxCount: 1, enabled: true });
    expect((await mr.enabledRules(h.db)).find((r) => r.publicId === publicId)!.conditions).toHaveLength(2);

    const again = await mr.upsert(h.db, { planId: w.plan2, categoryKey: w.cat, condition: "exclusive_to_plan", maxCount: 3, enabled: false });
    expect(again.publicId).toBe(publicId);
    expect(await conds(publicId)).toHaveLength(2);
    expect((await mr.listAll(h.db)).filter((r) => r.categoryKey === w.cat && r.planPublicId === w.plan2)).toEqual([expect.objectContaining({ maxCount: 3, enabled: false })]);

    await mr.updateRule(h.db, publicId, { maxCount: 2, enabled: true }, { evict });
    expect((await h.db.select().from(s.mealRules).where(eq(s.mealRules.id, publicId)))[0]).toMatchObject({ maxCount: 2, actionValue: 2, enabled: true });
    await mr.updateRule(h.db, publicId, { enabled: false });
    expect((await h.db.select().from(s.mealRules).where(eq(s.mealRules.id, publicId)))[0]).toMatchObject({ maxCount: 2, enabled: false });

    await mr.deleteRule(h.db, publicId, { evict });
    expect(await h.db.select().from(s.mealRules).where(eq(s.mealRules.id, publicId))).toEqual([]);
    expect(await conds(publicId)).toEqual([]);
    expect(evict).toHaveBeenCalled();
    await expect(mr.deleteRule(h.db, publicId)).rejects.toThrow(/Meal rule not found/);
  });

  it("refuses a bad limit, a category the plan lacks and an unknown rule or plan", async () => {
    const w = await world();
    const base = { planId: w.plan2, categoryKey: w.cat, condition: "exclusive_to_plan" as const };
    await expect(mr.upsert(h.db, { ...base, maxCount: 0 })).rejects.toThrow();
    await expect(mr.upsert(h.db, { ...base, maxCount: 1.5 })).rejects.toThrow();
    await expect(mr.upsert(h.db, { ...base, categoryKey: "nothing", maxCount: 1 })).rejects.toThrow(/nothing/);
    await expect(mr.upsertByPlanPublicId(h.db, { planPublicId: "pln_nope", categoryKey: w.cat, condition: "exclusive_to_plan", maxCount: 1 })).rejects.toThrow(/Plan not found/);
    await expect(mr.updateRule(h.db, "mlr_gone", { maxCount: 1 })).rejects.toThrow(/Meal rule not found/);
    await expect(mr.updateRule(h.db, "mlr_gone", { maxCount: 0 })).rejects.toThrow();
  });

  it("two simultaneous upserts of one (plan, category) leave exactly one rule", async () => {
    const w = await world();
    const base = { planId: w.plan2, categoryKey: w.cat, condition: "exclusive_to_plan" as const };
    const res = await Promise.allSettled([mr.upsert(h.db, { ...base, maxCount: 1 }), mr.upsert(h.db, { ...base, maxCount: 2 }), mr.upsert(h.db, { ...base, maxCount: 3 })]);
    expect(res.every((r) => r.status === "fulfilled")).toBe(true);
    const rows = await h.db.select().from(s.mealRules).where(eq(s.mealRules.planId, w.plan2));
    expect(rows).toHaveLength(1);
    expect(await conds(rows[0]!.id)).toHaveLength(2);
  });
});

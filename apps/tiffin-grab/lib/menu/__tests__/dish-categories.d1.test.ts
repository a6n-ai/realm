import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import * as dc from "../dish-categories.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

async function world() {
  const { order } = await seedOrder(h.db, "active");
  const [plan2] = await h.db.insert(s.plans).values({ key: `p2${tag()}`, name: "Plan two" } as never).returning();
  const k = tag();
  return { plan: order.planId, plan2: plan2!.id, sizeId: order.mealSizeId, k };
}
const category = async (key: string, over: Record<string, unknown> = {}) =>
  (await h.db.insert(s.dishCategories).values({ key, label: key, enabled: true, ...over } as never).returning())[0]!;
const planLinks = async (categoryId: string) => (await h.db.select().from(s.categoryPlans).where(eq(s.categoryPlans.categoryId, categoryId))).map((r) => r.planId).sort();

describe("dish categories", () => {
  it("creates a category with its plans in one batch, and an unknown plan writes nothing", async () => {
    const w = await world();
    const evict = vi.fn(async () => {});
    const audit = vi.fn(async () => {});
    const row = await dc.createDishCategory(h.db, { key: `salad_${w.k}`, label: "Salad", planIds: [w.plan, w.plan2], selectable: true }, { evictDerived: evict, audit, actorId: null });
    expect(row).toMatchObject({ key: `salad_${w.k}`, enabled: true, selectable: true, tuUnitSize: "8.00" });
    expect(await planLinks(row.id)).toEqual([w.plan, w.plan2].sort());
    expect(evict).toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ entity: "dish_categories", operation: "create", entityPublicId: row.id }));

    await expect(dc.createDishCategory(h.db, { key: `bad_${w.k}`, label: "Bad", planIds: [w.plan, "pln_nope"] })).rejects.toThrow(/Unknown plan/);
    expect(await h.db.select().from(s.dishCategories).where(eq(s.dishCategories.key, `bad_${w.k}`))).toHaveLength(0);
  });

  it("updates fields and replaces plans together; retire and restore map active onto enabled", async () => {
    const w = await world();
    const row = await dc.createDishCategory(h.db, { key: `dal_${w.k}`, label: "Dal", planIds: [w.plan] });
    const up = await dc.updateDishCategory(h.db, row.id, { label: "Daal", planIds: [w.plan2], tuUnitSize: 4 });
    expect(up).toMatchObject({ label: "Daal", tuUnitSize: "4.00" });
    expect(await planLinks(row.id)).toEqual([w.plan2]);
    await expect(dc.updateDishCategory(h.db, row.id, { planIds: ["pln_nope"], label: "Never" })).rejects.toThrow(/Unknown plan/);
    expect((await dc.updateDishCategory(h.db, row.id, {})).label).toBe("Daal");
    expect((await dc.updateDishCategory(h.db, row.id, { active: false })).enabled).toBe(false);
    expect((await dc.updateDishCategory(h.db, row.id, { active: true })).enabled).toBe(true);
    expect(await dc.deleteDishCategory(h.db, row.id)).toBe(1);
    expect((await h.db.select().from(s.dishCategories).where(eq(s.dishCategories.id, row.id)))[0]!.enabled).toBe(false);
    await expect(dc.updateDishCategory(h.db, "slt_missing", { label: "x" })).rejects.toThrow(/Not found/);
    await expect(dc.deleteDishCategory(h.db, "slt_missing")).rejects.toThrow(/Not found/);
    await expect(dc.setPlans(h.db, "slt_missing", [])).rejects.toThrow(/Category not found/);
  });

  it("lists enabled slots in sort order, by plan and by food category, and the plan maps", async () => {
    const w = await world();
    const [b, a, off] = [await category(`b_${w.k}`, { sortOrder: 2 }), await category(`a_${w.k}`, { sortOrder: 1 }), await category(`off_${w.k}`, { sortOrder: 0, enabled: false })];
    await dc.setPlans(h.db, a.id, [w.plan]);
    await dc.setPlans(h.db, b.id, [w.plan, w.plan2]);
    await dc.setPlans(h.db, off.id, [w.plan]);
    expect((await dc.forPlan(h.db, w.plan)).map((c) => c.key).filter((k) => k.endsWith(w.k))).toEqual([`a_${w.k}`, `b_${w.k}`]);
    expect((await dc.forPlan(h.db, w.plan2)).map((c) => c.key)).toEqual([`b_${w.k}`]);
    const [plan] = await h.db.select({ fc: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, w.plan));
    expect((await dc.forFoodCategory(h.db, plan!.fc)).map((c) => c.key)).toEqual(expect.arrayContaining([`a_${w.k}`, `b_${w.k}`]));
    expect((await dc.forFoodCategory(h.db, plan!.fc)).filter((c) => c.key === `b_${w.k}`)).toHaveLength(1);
    expect((await dc.enabledCategories(h.db)).map((c) => c.key)).not.toContain(`off_${w.k}`);
    expect((await dc.plansByCategory(h.db)).get(b.id)!.sort()).toEqual([w.plan, w.plan2].sort());
    expect((await dc.plansByCategoryKey(h.db)).get(`a_${w.k}`)).toEqual([w.plan]);
    expect((await dc.planKeysByCategoryKey(h.db)).get(`a_${w.k}`)).toHaveLength(1);
    await dc.setPlans(h.db, b.id, []);
    expect(await planLinks(b.id)).toEqual([]);
  });

  it("groups active add-ons by their category", async () => {
    const w = await world();
    await h.db.insert(s.addons).values([
      { key: `ad1${w.k}`, name: "B add", category: `c${w.k}`, planId: w.plan, pricePerTiffin: "2.50", tuAmount: "0.50", maxQty: 3 },
      { key: `ad2${w.k}`, name: "A add", category: `c${w.k}`, planId: w.plan, pricePerTiffin: "1.00", active: false },
      { key: `ad3${w.k}`, name: "A add", category: `c${w.k}`, planId: w.plan, pricePerTiffin: "1.00" },
    ] as never);
    const got = (await dc.addonsByDishCategory(h.db)).get(`c${w.k}`)!;
    expect(got.map((a) => a.name)).toEqual(["A add", "B add"]);
    expect(got[1]).toMatchObject({ pricePerTiffin: 2.5, tuAmount: 0.5, maxQty: 3 });
  });
});

describe("swap pairs", () => {
  async function pairWorld() {
    const w = await world();
    const [from, to, off] = [await category(`from_${w.k}`), await category(`to_${w.k}`), await category(`offc_${w.k}`, { enabled: false })];
    return { ...w, from, to, off };
  }

  it("adds, lists, edits and removes; a disabled or unknown category is refused", async () => {
    const w = await pairWorld();
    const pair = await dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan, { exchangeOverrides: [{ giveTu: 1, receiveTu: 2 }] });
    expect(pair).toMatchObject({ planId: w.plan, mealSizeId: null, naturalFallback: true, receivesMissing: false, exchangeOverrides: [{ giveTu: 1, receiveTu: 2 }] });
    expect(await dc.swapPairExists(h.db, w.from.key, w.to.key, w.plan)).toBe(true);
    expect(await dc.swapPairExists(h.db, w.from.key, w.to.key, w.plan2)).toBe(false);
    const listed = (await dc.listSwapPairs(h.db)).find((p) => p.id === pair.id)!;
    expect(listed).toMatchObject({ fromKey: w.from.key, toKey: w.to.key, planId: w.plan, planName: "Plan", mealSizeId: null });

    const edited = await dc.editSwapPair(h.db, pair.id, w.from.key, w.to.key, null, { receivesMissing: true });
    expect(edited).toMatchObject({ planId: null, receivesMissing: true, naturalFallback: true });
    expect((await dc.listSwapPairs(h.db)).find((p) => p.id === pair.id)).toMatchObject({ planId: null, planName: "All plans" });
    expect(await dc.swapPairExists(h.db, w.from.key, w.to.key, w.plan2)).toBe(true);

    await expect(dc.addSwapPair(h.db, w.from.key, w.off.key, null)).rejects.toThrow(/disabled or not found/);
    await expect(dc.addSwapPair(h.db, "nope", w.to.key, null)).rejects.toThrow(/disabled or not found/);
    await expect(dc.editSwapPair(h.db, "csp_missing", w.from.key, w.to.key)).rejects.toThrow(/Swap pair not found/);
    await dc.removeSwapPair(h.db, pair.id);
    await expect(dc.removeSwapPair(h.db, pair.id)).rejects.toThrow(/Swap pair not found/);
  });

  it("refuses a duplicate in each of the three scopes, and an edit onto an existing rule", async () => {
    const w = await pairWorld();
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan, { mealSizeId: w.sizeId })).resolves.toMatchObject({ mealSizeId: w.sizeId });
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan, { mealSizeId: w.sizeId })).rejects.toThrow(/already exists/);
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, null)).resolves.toBeTruthy();
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, null)).rejects.toThrow(/already exists/);
    const planRule = await dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan);
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan)).rejects.toThrow(/already exists/);
    const other = await dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan2);
    await expect(dc.editSwapPair(h.db, other.id, w.from.key, w.to.key, w.plan)).rejects.toThrow(/already exists/);
    expect((await h.db.select().from(s.categorySwapPairs).where(eq(s.categorySwapPairs.id, other.id)))[0]!.planId).toBe(w.plan2);
    expect(planRule.id).not.toBe(other.id);
  });

  it("a meal size rule needs a size on the plan, and follows the size's plan", async () => {
    const w = await pairWorld();
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, w.plan2, { mealSizeId: w.sizeId })).rejects.toThrow(/not on this plan/);
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, null, { mealSizeId: "msz_nope" })).rejects.toThrow(/Meal size not found/);
    await expect(dc.addSwapPair(h.db, w.from.key, w.to.key, "pln_nope")).rejects.toThrow(/Plan not found/);
    const bySize = await dc.addSwapPair(h.db, w.from.key, w.to.key, null, { mealSizeId: w.sizeId });
    expect(bySize.planId).toBe(w.plan);
    // An edit that does not name a meal size keeps the row's current one.
    expect((await dc.editSwapPair(h.db, bySize.id, w.from.key, w.to.key, null, { naturalFallback: false })).mealSizeId).toBe(w.sizeId);
    expect((await dc.editSwapPair(h.db, bySize.id, w.from.key, w.to.key, null, {}, {})).naturalFallback).toBe(false);
    expect((await dc.editSwapPair(h.db, bySize.id, w.from.key, w.to.key, w.plan, { mealSizeId: null })).mealSizeId).toBeNull();
  });

  it("offers a meal size's pairs only where the plan has a dish to receive and the units fit", async () => {
    const w = await pairWorld();
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: w.sizeId, planId: w.plan, name: "A", category: w.from.key, tuAmount: "1.00", sortOrder: 0 },
      { mealSizeId: w.sizeId, planId: w.plan, name: "B", category: w.to.key, tuAmount: "1.00", sortOrder: 1 },
    ] as never);
    await dc.setPlans(h.db, w.from.id, [w.plan]);
    await dc.setPlans(h.db, w.to.id, [w.plan]);
    await dc.addSwapPair(h.db, w.from.key, w.to.key, null, { receivesMissing: true });
    expect(await dc.reachablePlanIdsForMealSize(h.db, w.sizeId)).toEqual([w.plan]);
    expect(await dc.swapPairRuleForMealSize(h.db, w.from.key, w.to.key, w.sizeId)).toBeNull();
    expect(await dc.swapPairsForMealSize(h.db, w.sizeId)).toEqual([]);

    await h.db.insert(s.dishes).values({ name: `Dish ${w.k}`, planId: w.plan, category: w.to.key } as never);
    expect(await dc.swapPairRuleForMealSize(h.db, w.from.key, w.to.key, w.sizeId)).toMatchObject({ naturalFallback: true, receivesMissing: true });
    expect((await dc.swapCategoriesForMealSize(h.db, w.sizeId)).get(w.to.key)).toMatchObject({ key: w.to.key, pickTu: 1 });
    expect(await dc.swapPairsForMealSize(h.db, w.sizeId)).toEqual([expect.objectContaining({ fromCategory: w.from.key, toCategory: w.to.key })]);
  });
});

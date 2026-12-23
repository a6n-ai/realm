import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { DEFAULT_MEAL_TYPES } from "../meal-types";
import * as menu from "../menu.d1";
import type { DraftMenuItem } from "../menu.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86_400_000).toISOString().slice(0, 10);
// 2031-01-06 is a Monday; every test takes the next one, since (week, category) is unique.
let weeks = 0;
const nextMonday = () => addDays("2031-01-06", 7 * (weeks += 1));

/** A plan (Veg), a second plan, three enabled categories on both, and a dish per plan in each. */
async function world(foodCategory = "tiffin") {
  const k = tag();
  const [veg, nv] = await h.db.insert(s.plans).values([
    { key: `veg${k}`, name: `Veg ${k}`, foodCategory }, { key: `nv${k}`, name: `Non-veg ${k}`, foodCategory },
  ] as never).returning();
  const cats = await h.db.insert(s.dishCategories).values(["sabzi", "rice", "roti"].map((c, i) => ({ key: `${c}_${k}`, label: c, enabled: true, selectable: c === "sabzi", sortOrder: i }))).returning();
  const plans = [veg!, nv!];
  await h.db.insert(s.categoryPlans).values(cats.flatMap((c) => plans.map((p) => ({ categoryId: c.id, planId: p.id }))) as never);
  const dishes = await h.db.insert(s.dishes).values(cats.flatMap((c) => plans.map((p) => ({ name: `${c.key} ${p.key}`, planId: p.id, category: c.key })))).returning();
  const dish = (cat: number, plan: 0 | 1) => dishes.find((d) => d.category === cats[cat]!.key && d.planId === plans[plan]!.id)!;
  const [size] = await h.db.insert(s.mealSizes).values({ key: `size${k}`, name: "Size", planId: veg!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
  return { k, veg: veg!, nv: nv!, cats, dish, size: size!, foodCategory };
}
type World = Awaited<ReturnType<typeof world>>;
const item = (w: World, cat: number, plan: 0 | 1, over: Partial<DraftMenuItem> = {}): DraftMenuItem => ({ id: null, dayOfWeek: "mon", slot: w.cats[cat]!.key, dishId: w.dish(cat, plan).id, isDefault: false, ...over });
const stored = (weekId: string) => h.db.select().from(s.menuItems).where(eq(s.menuItems.menuWeekId, weekId));
const status = async (id: string) => (await h.db.select().from(s.menuWeeks).where(eq(s.menuWeeks.id, id)))[0]!.status;
/** D1 allows 100 params a statement, so seed dishes in small inserts. */
async function manyDishes(prefix: string, planId: string, category: string, count: number) {
  const out: (typeof s.dishes.$inferSelect)[] = [];
  for (let i = 0; i < count; i += 5) {
    out.push(...(await h.db.insert(s.dishes).values(Array.from({ length: Math.min(5, count - i) }, (_, j) => ({ name: `${prefix}${i + j}`, planId, category }))).returning()));
  }
  return out;
}
const runningCustomers = async (foodCategory: string) =>
  (await h.db.selectDistinct({ id: s.users.id }).from(s.users).innerJoin(s.orders, eq(s.orders.userId, s.users.id)).innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(eq(s.orders.status, "active"), eq(s.plans.foodCategory, foodCategory)))).map((r) => r.id).sort();
const tokenOf = async (weekId: string) => (await menu.weekWithItems(h.db, weekId)).week!.updatedAt;
async function draftWeek(w: World) {
  const week = await menu.upsertWeek(h.db, { weekStart: nextMonday(), foodCategory: w.foodCategory });
  return week;
}

describe("weeks and items", () => {
  it("creates a week once, stamps its cutoff, and rejects a bad start day or category", async () => {
    const w = await world();
    const audit = vi.fn(async () => {});
    const start = nextMonday();
    const week = await menu.upsertWeek(h.db, { weekStart: start, foodCategory: "tiffin" }, { audit });
    expect(week).toMatchObject({ weekStart: start, foodCategory: "tiffin", status: "draft" });
    expect(week.orderCutoff).toBeGreaterThan(0);
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "create", entityPublicId: week.id }));
    const again = await menu.upsertWeek(h.db, { weekStart: start, foodCategory: "tiffin" }, { audit });
    expect(again.id).toBe(week.id);
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: "update" }));
    await expect(menu.upsertWeek(h.db, { weekStart: addDays(start, 1), foodCategory: "tiffin" })).rejects.toThrow(/start on a Monday/);
    await expect(menu.upsertWeek(h.db, { weekStart: start, foodCategory: "nope" })).rejects.toThrow(/food category/);
    void w;
    const same = nextMonday();
    const rows = await Promise.all([1, 2, 3].map(() => menu.upsertWeek(h.db, { weekStart: same, foodCategory: "tiffin" })));
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
  });

  it("adds an item once, validating slot, dish and the draft lock; removes, reorders and defaults", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const add = (cat: number, plan: 0 | 1, pos = 0, day: "mon" | "tue" = "mon") => menu.addItem(h.db, { menuWeekId: week.id, dayOfWeek: day, slot: w.cats[cat]!.key, dishId: w.dish(cat, plan).id, position: pos });
    const a = await add(0, 0, 0);
    expect(a).toMatchObject({ menuWeekId: week.id, isDefault: false, position: 0 });
    expect(await add(0, 0, 1)).toBeNull();
    const b = (await add(0, 1, 1))!;
    await expect(menu.addItem(h.db, { menuWeekId: week.id, dayOfWeek: "mon", slot: w.cats[1]!.key, dishId: w.dish(0, 0).id, position: 0 })).rejects.toThrow(/does not match slot/);
    await expect(menu.addItem(h.db, { menuWeekId: week.id, dayOfWeek: "mon", slot: "ghost", dishId: w.dish(0, 0).id, position: 0 })).rejects.toThrow(/not enabled/);
    await expect(menu.addItem(h.db, { menuWeekId: week.id, dayOfWeek: "mon", slot: w.cats[0]!.key, dishId: "dsh_nope", position: 0 })).rejects.toThrow(/Dish not found/);
    await expect(menu.addItem(h.db, { menuWeekId: "mnw_nope", dayOfWeek: "mon", slot: w.cats[0]!.key, dishId: w.dish(0, 0).id, position: 0 })).rejects.toThrow(/Week not found/);

    await menu.reorderItems(h.db, { menuWeekId: week.id, dayOfWeek: "mon", slot: w.cats[0]!.key, orderedItemIds: [b.id, a!.id] });
    expect((await menu.weekWithItems(h.db, week.id)).items.map((i) => [i.publicId, i.position])).toEqual([[b.id, 0], [a!.id, 1]]);

    // One default per (day, slot, plan): Veg and Non-veg each keep theirs; the same item again toggles it off.
    await menu.setDefault(h.db, { itemId: a!.id });
    await menu.setDefault(h.db, { itemId: b.id });
    const flags = async () => Object.fromEntries((await stored(week.id)).map((r) => [r.id, r.isDefault]));
    expect(await flags()).toEqual({ [a!.id]: true, [b.id]: true });
    const a2 = (await add(0, 0, 2, "tue"))!;
    await menu.setDefault(h.db, { itemId: a2.id });
    expect((await flags())[a!.id]).toBe(true);
    await menu.setDefault(h.db, { itemId: a!.id });
    expect((await flags())[a!.id]).toBe(false);
    await expect(menu.setDefault(h.db, { itemId: "mni_nope" })).rejects.toThrow(/not found/);

    await menu.removeItem(h.db, b.id);
    await expect(menu.removeItem(h.db, b.id)).rejects.toThrow(/not found/);
    await menu.markReady(h.db, week.id);
    await expect(add(1, 0)).rejects.toThrow(/locked/);
    await expect(menu.removeItem(h.db, a!.id)).rejects.toThrow(/marked ready/);
    await expect(menu.reorderItems(h.db, { menuWeekId: week.id, dayOfWeek: "mon", slot: "x", orderedItemIds: [a!.id] })).rejects.toThrow(/marked ready/);
    await expect(menu.setDefault(h.db, { itemId: a!.id })).rejects.toThrow(/draft week/);
    expect(await stored(week.id)).toHaveLength(2);
  });

  it("a meal menu lists its dishes once, on its one day", async () => {
    const w = await world("healthy");
    const week = await draftWeek(w);
    const base = { menuWeekId: week.id, position: 0 };
    await expect(menu.addItem(h.db, { ...base, dayOfWeek: "tue", slot: w.cats[0]!.key, dishId: w.dish(0, 0).id })).rejects.toThrow(/lists its dishes on Monday/);
    await menu.addItem(h.db, { ...base, dayOfWeek: "mon", slot: w.cats[0]!.key, dishId: w.dish(0, 0).id });
    await h.db.update(s.dishes).set({ category: null }).where(eq(s.dishes.id, w.dish(0, 0).id));
    await expect(menu.addItem(h.db, { ...base, dayOfWeek: "mon", slot: w.cats[1]!.key, dishId: w.dish(0, 0).id })).rejects.toThrow(/listed once/);
  });
});

describe("saveWeek", () => {
  it("saves a long list in one go (past D1's 100 params), then diffs add, move and remove, with positions from the order", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const extra = await manyDishes(`bulk${w.k}`, w.veg.id, w.cats[0]!.key, 20);
    const items = (days: ("mon" | "tue" | "wed" | "thu")[]): DraftMenuItem[] =>
      days.flatMap((day) => extra.map((d) => ({ id: null, dayOfWeek: day, slot: w.cats[0]!.key, dishId: d.id, isDefault: false })));
    const first = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items: items(["mon", "tue", "wed"]) });
    expect(first.items).toHaveLength(60);
    expect(first.updatedAt).toBeGreaterThan(week.updatedAt);
    expect(first.items.filter((i) => i.dayOfWeek === "mon").map((i) => i.position)).toEqual(Array.from({ length: 20 }, (_, i) => i));

    // Keep Mon as is, move the Tue rows to Thu, drop Wed, and put a default on one.
    const keep = first.items.filter((i) => i.dayOfWeek === "mon");
    const move = first.items.filter((i) => i.dayOfWeek === "tue").map((i) => ({ ...i, dayOfWeek: "thu" as const }));
    move[0]!.isDefault = true;
    const second = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: first.updatedAt, items: [...keep, ...move] });
    expect(second.items).toHaveLength(40);
    expect(new Set(second.items.map((i) => i.id))).toEqual(new Set([...keep, ...move].map((i) => i.id)));
    expect(second.items.find((i) => i.id === move[0]!.id)).toMatchObject({ dayOfWeek: "thu", isDefault: true });
    expect(await stored(week.id)).toHaveLength(40);
  });

  it("rejects a stale tab and a reused token with nothing written", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const save = (token: number, items: DraftMenuItem[]) => menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: token, items });
    const ok = await save(week.updatedAt, [item(w, 0, 0)]);
    await expect(save(week.updatedAt, [item(w, 0, 0), item(w, 1, 0)])).rejects.toThrow(/changed in another tab/);
    expect(await stored(week.id)).toHaveLength(1);
    const res = await Promise.allSettled([save(ok.updatedAt, [ok.items[0]!, item(w, 1, 0)]), save(ok.updatedAt, [ok.items[0]!, item(w, 2, 0)])]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stored(week.id)).toHaveLength(2);
  });

  it("applies the same rules as adding one by one, all or nothing", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const bad = (items: DraftMenuItem[], re: RegExp) => expect(menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items })).rejects.toThrow(re);
    await bad([item(w, 0, 0), item(w, 0, 0)], /listed twice/);
    await bad([item(w, 0, 0, { isDefault: true }), item(w, 0, 0, { dishId: w.dish(0, 0).id, slot: w.cats[0]!.key, isDefault: true, dayOfWeek: "mon" })], /listed twice|Only one dish/);
    await bad([item(w, 0, 0, { slot: w.cats[1]!.key })], /does not match slot/);
    await bad([item(w, 0, 0, { slot: "ghost" })], /does not exist/);
    await h.db.update(s.dishCategories).set({ enabled: false }).where(eq(s.dishCategories.id, w.cats[2]!.id));
    await bad([item(w, 2, 0)], /not enabled/);
    await bad([item(w, 0, 0, { dishId: "dsh_nope" })], /Dish not found/);
    await bad([{ ...item(w, 0, 0), id: "mni_nope" }], /no longer exists/);
    await expect(menu.saveWeek(h.db, { menuWeekId: "mnw_nope", expectedUpdatedAt: 0, items: [] })).rejects.toThrow(/Week not found/);
    expect(await stored(week.id)).toHaveLength(0);
    expect(await status(week.id)).toBe("draft");
    await menu.markReady(h.db, week.id);
    await bad([item(w, 0, 0)], /marked ready/);
    await menu.release(h.db, week.id);
    await bad([item(w, 0, 0)], /released/);
  });

  it("an amend of a released day menu clears picks the new list no longer offers, and reports them", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const saved = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items: [item(w, 0, 0), item(w, 0, 1), item(w, 1, 0)] });
    await menu.markReady(h.db, week.id);
    await menu.release(h.db, week.id);
    const { order } = await seedOrder(h.db, "active");
    const pick = (dish: number, plan: 0 | 1, cat = 0) => ({ orderId: order.id, menuWeekId: week.id, dayOfWeek: "mon", categoryId: w.cats[cat]!.id, personIndex: 1, pickIndex: 1, dishId: w.dish(dish, plan).id });
    await h.db.insert(s.mealSelections).values([pick(0, 0), { ...pick(0, 1), personIndex: 2 }, { ...pick(1, 0, 1), personIndex: 3 }] as never);

    const keep = saved.items.filter((i) => i.dishId !== w.dish(0, 1).id);
    const impact = await menu.amendImpact(h.db, { menuWeekId: week.id, items: keep });
    expect(impact).toMatchObject({ resetPicks: 1, affectedOrders: 1, days: ["mon"] });
    const evict = vi.fn(async () => {});
    const out = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: await tokenOf(week.id), items: keep, amend: true }, { evictPublished: evict });
    expect(out.resetPicks).toBe(1);
    expect(evict).toHaveBeenCalled();
    expect(await h.db.select().from(s.mealSelections).where(eq(s.mealSelections.menuWeekId, week.id))).toHaveLength(2);
    expect(await status(week.id)).toBe("released");
  });

  it("an amend of a meal menu counts the removed dish's meals and clears them after the menu commits", async () => {
    const w = await world("healthy");
    const week = await draftWeek(w);
    const saved = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items: [item(w, 0, 0), item(w, 1, 0)] });
    await menu.markReady(h.db, week.id);
    await menu.release(h.db, week.id);

    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ planId: w.veg.id, ordering: "quantity", unitsPerDelivery: [4] } as never).where(eq(s.orders.id, order.id));
    const [open, past] = await h.db.insert(s.deliveries).values([
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: week.weekStart, status: "scheduled", cutoffAt: Date.UTC(2099, 0, 1), tiffinUnits: 4 },
      { orderId: order.id, organizationId: order.organizationId, deliveryDate: addDays(week.weekStart, 1), status: "scheduled", cutoffAt: Date.UTC(2000, 0, 1), tiffinUnits: 4 },
    ] as never).returning();
    const gone = w.dish(0, 0).id;
    await h.db.insert(s.deliveryDishPicks).values([
      { deliveryId: open!.id, dishId: gone, quantity: 3 }, { deliveryId: past!.id, dishId: gone, quantity: 1, autoQuantity: 1 },
      { deliveryId: open!.id, dishId: w.dish(1, 0).id, quantity: 1 },
    ] as never);

    const keep = saved.items.filter((i) => i.dishId !== gone);
    expect(await menu.amendImpact(h.db, { menuWeekId: week.id, items: keep })).toMatchObject({ resetPicks: 2, meals: 5, affectedOrders: 1, pastCutoff: 1, deliveryDates: [week.weekStart, addDays(week.weekStart, 1)] });
    const clear = vi.fn(async () => ({ orders: 1, failed: ["ord_x"] }));
    const out = await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: await tokenOf(week.id), items: keep, amend: true }, { clearRemovedDishes: clear });
    expect(clear).toHaveBeenCalledWith(week.id, [gone]);
    expect(out).toMatchObject({ resetPicks: 2, clearedPicks: { orders: 1, failed: ["ord_x"] } });
    expect(await stored(week.id)).toHaveLength(1);
  });
});

describe("copy, problems, status", () => {
  it("copies into a draft of the same category only, replacing what was there", async () => {
    const w = await world();
    const [from, to] = [await draftWeek(w), await draftWeek(w)];
    await menu.saveWeek(h.db, { menuWeekId: from.id, expectedUpdatedAt: from.updatedAt, items: [item(w, 0, 0), item(w, 1, 0), item(w, 2, 0, { dayOfWeek: "tue" })] });
    await menu.addItem(h.db, { menuWeekId: to.id, dayOfWeek: "mon", slot: w.cats[0]!.key, dishId: w.dish(0, 1).id, position: 0 });
    expect(await menu.copyWeek(h.db, { fromWeekId: from.id, toWeekId: to.id })).toEqual({ copied: 3 });
    expect((await stored(to.id)).map((r) => r.dishId).sort()).toEqual([w.dish(0, 0).id, w.dish(1, 0).id, w.dish(2, 0).id].sort());
    const empty = await draftWeek(w);
    await expect(menu.copyWeek(h.db, { fromWeekId: empty.id, toWeekId: to.id })).rejects.toThrow(/no dishes/);
    await expect(menu.copyWeek(h.db, { fromWeekId: "mnw_nope", toWeekId: to.id })).rejects.toThrow(/Source week not found/);
    const other = await menu.upsertWeek(h.db, { weekStart: nextMonday(), foodCategory: "healthy" });
    await expect(menu.copyWeek(h.db, { fromWeekId: from.id, toWeekId: other.id })).rejects.toThrow(/same category/);
    await menu.markReady(h.db, to.id);
    await expect(menu.copyWeek(h.db, { fromWeekId: from.id, toWeekId: to.id })).rejects.toThrow(/marked ready/);
    expect(await stored(to.id)).toHaveLength(3);
  });

  it("copies a week of 40 items (one statement each)", async () => {
    const w = await world();
    const [from, to] = [await draftWeek(w), await draftWeek(w)];
    const dishes = await manyDishes(`cp${w.k}`, w.veg.id, w.cats[0]!.key, 40);
    await menu.saveWeek(h.db, { menuWeekId: from.id, expectedUpdatedAt: from.updatedAt, items: dishes.map((d) => ({ id: null, dayOfWeek: "mon" as const, slot: w.cats[0]!.key, dishId: d.id, isDefault: false })) });
    expect(await menu.copyWeek(h.db, { fromWeekId: from.id, toWeekId: to.id })).toEqual({ copied: 40 });
    expect(await stored(to.id)).toHaveLength(40);
  });

  it("warns about categories a plan's sizes need but the week leaves empty, and fixed slots with surplus", async () => {
    const w = await world();
    const week = await draftWeek(w);
    // The size asks Veg for sabzi (selectable) and rice (fixed); Non-veg asks for nothing.
    await h.db.insert(s.mealSizeItems).values([
      { mealSizeId: w.size.id, planId: w.veg.id, name: "S", category: w.cats[0]!.key, sortOrder: 0 },
      { mealSizeId: w.size.id, planId: w.veg.id, name: "R", category: w.cats[1]!.key, sortOrder: 1 },
    ] as never);
    expect(await menu.releaseProblems(h.db, week.id)).toEqual([]);
    const extraRice = (await h.db.insert(s.dishes).values({ name: `rice2 ${w.k}`, planId: w.veg.id, category: w.cats[1]!.key }).returning())[0]!;
    await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items: [item(w, 0, 0), item(w, 1, 0), { ...item(w, 1, 0), dishId: extraRice.id }, item(w, 0, 0, { dayOfWeek: "tue" })] });
    const found = (await menu.releaseProblems(h.db, week.id)).filter((p) => p.planPublicId === w.veg.id);
    expect(found.find((p) => p.kind === "extra")).toMatchObject({ day: "mon", dishNames: [`${w.cats[1]!.key} ${w.veg.key}`, `rice2 ${w.k}`] });
    expect(found.map((p) => `${p.kind}:${p.day}:${p.categoryKey}`).sort()).toEqual([`extra:mon:${w.cats[1]!.key}`, `missing:tue:${w.cats[1]!.key}`].sort());
    expect((await menu.releaseProblems(h.db, week.id)).filter((p) => p.planPublicId === w.nv.id)).toEqual([]);
    await expect(menu.releaseProblems(h.db, "mnw_nope")).rejects.toThrow(/Week not found/);
  });

  it("moves draft, ready, released in order, and each wrong step is refused", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const evictReleased = vi.fn(async () => {});
    await expect(menu.backToDraft(h.db, week.id)).rejects.toThrow(/marked ready can go back/);
    await expect(menu.release(h.db, week.id)).rejects.toThrow(/Mark the menu ready/);
    await menu.markReady(h.db, week.id, { evictReleased });
    await expect(menu.markReady(h.db, week.id)).rejects.toThrow(/Only a draft/);
    await menu.backToDraft(h.db, week.id, { evictReleased });
    expect(evictReleased).toHaveBeenCalledTimes(2);
    await menu.markReady(h.db, week.id);
    await menu.release(h.db, week.id, { now: () => 1234567 });
    expect((await h.db.select().from(s.menuWeeks).where(eq(s.menuWeeks.id, week.id)))[0]).toMatchObject({ status: "released", releasedAt: 1234567 });
    await expect(menu.release(h.db, week.id)).rejects.toThrow(/already released/);
    await expect(menu.markReady(h.db, "mnw_nope")).rejects.toThrow(/Week not found/);
  });
});

describe("release announcement", () => {
  it("mails every active customer of the category on the marketing stream, once", async () => {
    const w = await world();
    const week = await draftWeek(w);
    // Two running customers of this category, one cancelled, one on another category.
    const mk = async (planId: string, status: "active" | "cancelled") => {
      const { order, user } = await seedOrder(h.db, status);
      await h.db.update(s.orders).set({ planId }).where(eq(s.orders.id, order.id));
      return user.id;
    };
    const [a, b, cancelled] = [await mk(w.veg.id, "active"), await mk(w.nv.id, "active"), await mk(w.veg.id, "cancelled")];
    const [otherPlan] = await h.db.insert(s.plans).values({ key: `ot${w.k}`, name: "Other", foodCategory: "healthy" } as never).returning();
    const other = await mk(otherPlan!.id, "active");
    await menu.markReady(h.db, week.id);
    const evict = vi.fn(async () => {});
    await menu.release(h.db, week.id, { evictPublished: evict });
    expect(evict).toHaveBeenCalled();
    const rows = await h.db.select().from(s.relayOutbox).where(like(s.relayOutbox.idempotencyKey, `menu_released:${week.id}:%`));
    expect(rows.map((r) => r.recipientId).sort()).toEqual(await runningCustomers("tiffin"));
    expect(rows.map((r) => r.recipientId)).toEqual(expect.arrayContaining([a, b]));
    expect(rows.every((r) => r.stream === "marketing" && r.event === "menu_released" && r.status === "pending")).toBe(true);
    expect(rows[0]!.payload).toMatchObject({ title: "This week's menu is out", href: "/me/deliveries" });
    expect(rows.map((r) => r.recipientId)).not.toContain(cancelled);
    expect(rows.map((r) => r.recipientId)).not.toContain(other);
    await expect(menu.release(h.db, week.id)).rejects.toThrow(/already released/);
    expect(await h.db.select().from(s.relayOutbox).where(like(s.relayOutbox.idempotencyKey, `menu_released:${week.id}:%`))).toHaveLength(rows.length);
  });

  it("announces to 150 customers in chunks; running it again changes nothing, and it picks up where a failed run stopped", async () => {
    const w = await world();
    const week = await draftWeek(w);
    for (let i = 0; i < 150; i += 10) {
      await Promise.all(Array.from({ length: 10 }, async () => {
        const { order } = await seedOrder(h.db, "active");
        await h.db.update(s.orders).set({ planId: w.veg.id }).where(eq(s.orders.id, order.id));
      }));
    }
    await expect(menu.announceRelease(h.db, week.id)).rejects.toThrow(/Only a released menu/);
    await menu.markReady(h.db, week.id);
    await menu.release(h.db, week.id);
    const mine = () => h.db.select().from(s.relayOutbox).where(like(s.relayOutbox.idempotencyKey, `menu_released:${week.id}:%`));
    const rows = await mine();
    expect(rows.length).toBeGreaterThanOrEqual(150);
    expect(rows.map((r) => r.recipientId).sort()).toEqual(await runningCustomers("tiffin"));
    expect(rows.every((r) => r.stream === "marketing")).toBe(true);
    // A crash after some chunks: drop a few rows, run again, the gap is filled and nothing doubles.
    for (const r of rows.slice(0, 60)) await h.db.delete(s.relayOutbox).where(eq(s.relayOutbox.id, r.id));
    expect(await menu.announceRelease(h.db, week.id)).toEqual({ customers: rows.length });
    expect(await mine()).toHaveLength(rows.length);
  });

  it("two simultaneous releases flip the week once and queue one mail per customer", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ planId: w.veg.id }).where(eq(s.orders.id, order.id));
    await menu.markReady(h.db, week.id);
    const res = await Promise.allSettled([menu.release(h.db, week.id), menu.release(h.db, week.id)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await h.db.select().from(s.relayOutbox).where(like(s.relayOutbox.idempotencyKey, `menu_released:${week.id}:%`));
    expect(rows.map((r) => r.recipientId).sort()).toEqual(await runningCustomers("tiffin"));
  });
});

describe("reads", () => {
  it("lists weeks with counts and menus, dishes, plans and size items for a category", async () => {
    const w = await world();
    const [a, b] = [await draftWeek(w), await draftWeek(w)];
    await menu.saveWeek(h.db, { menuWeekId: a.id, expectedUpdatedAt: a.updatedAt, items: [item(w, 0, 0), item(w, 1, 0)] });
    const weeks = await menu.listWeeks(h.db, "tiffin");
    expect(weeks.find((x) => x.publicId === a.id)).toMatchObject({ itemCount: 2, status: "draft" });
    expect(weeks.find((x) => x.publicId === b.id)!.itemCount).toBe(0);
    expect(weeks.map((x) => x.weekStart)).toEqual([...weeks.map((x) => x.weekStart)].sort().reverse());
    const menus = await menu.listWeekMenus(h.db, "tiffin");
    const mine = menus.find((x) => x.publicId === a.id)!;
    expect(mine.items.map((i) => i.dishName).sort()).toEqual([`${w.cats[0]!.key} ${w.veg.key}`, `${w.cats[1]!.key} ${w.veg.key}`].sort());
    expect(menus.find((x) => x.publicId === b.id)!.items).toEqual([]);
    expect(mine.slots.map((c) => c.key)).toEqual(expect.arrayContaining(w.cats.map((c) => c.key)));

    expect((await menu.activeDishes(h.db, "tiffin")).filter((d) => d.planId === w.veg.id)).toHaveLength(3);
    await h.db.update(s.dishes).set({ active: false }).where(eq(s.dishes.id, w.dish(0, 0).id));
    expect((await menu.activeDishes(h.db, "tiffin")).filter((d) => d.planId === w.veg.id)).toHaveLength(2);
    expect((await menu.activePlans(h.db, "tiffin")).filter((p) => p.publicId === w.veg.id)).toEqual([{ id: w.veg.id, publicId: w.veg.id, name: w.veg.name }]);
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: w.size.id, planId: w.veg.id, name: "S", category: w.cats[0]!.key } as never);
    expect(await menu.activeSizeItems(h.db, "tiffin")).toEqual(expect.arrayContaining([{ mealSizeId: w.size.id, category: w.cats[0]!.key, planId: w.veg.id }]));
    expect((await menu.dishPublicIds(h.db)).get(w.dish(0, 1).id)).toBe(w.dish(0, 1).id);
  });

  it("finds a released week by exact start, never another, and by many starts", async () => {
    const w = await world();
    const [a, b] = [await draftWeek(w), await draftWeek(w)];
    await menu.markReady(h.db, a.id);
    await menu.release(h.db, a.id);
    expect(await menu.getReleasedWeek(h.db, a.weekStart, "tiffin")).toEqual({ id: a.id, publicId: a.id, weekStart: a.weekStart });
    expect(await menu.getReleasedWeek(h.db, b.weekStart, "tiffin")).toBeNull();
    expect(await menu.getReleasedWeek(h.db, a.weekStart, "healthy")).toBeNull();
    expect(await menu.getReleasedWeeks(h.db, [], "tiffin")).toEqual([]);
    const many = [a.weekStart, b.weekStart, ...Array.from({ length: 120 }, (_, i) => addDays("2040-01-01", i * 7))];
    expect((await menu.getReleasedWeeks(h.db, many, "tiffin")).map((r) => r.id)).toEqual([a.id]);
  });

  it("counts the dishes customers chose on day and meal menus since a week", async () => {
    const w = await world();
    const week = await draftWeek(w);
    const { order } = await seedOrder(h.db, "active");
    await h.db.insert(s.mealSelections).values([1, 2, 3].map((p) => ({ orderId: order.id, menuWeekId: week.id, dayOfWeek: "mon", categoryId: w.cats[0]!.id, personIndex: p, pickIndex: 1, dishId: w.dish(0, 0).id })) as never);
    const [d] = await h.db.insert(s.deliveries).values({ orderId: order.id, organizationId: order.organizationId, deliveryDate: week.weekStart, status: "scheduled", cutoffAt: 1, tiffinUnits: 4 } as never).returning();
    await h.db.update(s.plans).set({ foodCategory: "tiffin" }).where(eq(s.plans.id, order.planId));
    await h.db.insert(s.deliveryDishPicks).values([{ deliveryId: d!.id, dishId: w.dish(0, 0).id, quantity: 2 }, { deliveryId: d!.id, dishId: w.dish(1, 0).id, quantity: 0, autoQuantity: 3 }] as never);
    const counts = await menu.dishPickCounts(h.db, week.weekStart, "tiffin");
    expect(counts[`${w.cats[0]!.key} ${w.veg.key}`]).toBe(5);
    expect(counts[`${w.cats[1]!.key} ${w.veg.key}`]).toBeUndefined();
    expect(await menu.dishPickCounts(h.db, addDays(week.weekStart, 7), "tiffin")).not.toHaveProperty(`${w.cats[0]!.key} ${w.veg.key}`);
  });

  it("builds the published poster for a released week, with the theme, nutrition per 100 g for day menus and facts for meal menus", async () => {
    const env = { mealTypes: async () => DEFAULT_MEAL_TYPES, dishFactLines: (d: string | null) => (d ? [`fact: ${d}`] : []) };
    const w = await world();
    const week = await draftWeek(w);
    await h.db.update(s.dishes).set({ kcalPer100g: 120, proteinG: "6.5", description: "Soft" }).where(eq(s.dishes.id, w.dish(0, 0).id));
    await menu.saveWeek(h.db, { menuWeekId: week.id, expectedUpdatedAt: week.updatedAt, items: [item(w, 0, 0), item(w, 1, 1)] });
    expect(await menu.getPublishedWeek(h.db, "tiffin", week.weekStart, null, env)).toBeNull();
    await menu.markReady(h.db, week.id);
    await menu.release(h.db, week.id);
    const poster = (await menu.getPublishedWeek(h.db, "tiffin", week.weekStart, null, env))!;
    expect(poster).toMatchObject({ weekStart: week.weekStart, ordering: "days", theme: DEFAULT_MEAL_TYPES.tiffin });
    expect(poster.items).toHaveLength(2);
    const sabzi = poster.items.find((i) => i.slot === w.cats[0]!.key)!;
    expect(sabzi).toMatchObject({ dishName: `${w.cats[0]!.key} ${w.veg.key}`, planName: w.veg.name, nutrition: { kcal: 120, protein: "6.5" }, facts: [] });
    expect(poster.items.find((i) => i.slot === w.cats[1]!.key)!.nutrition).toBeNull();
    expect(await menu.getPublishedWeek(h.db, "tiffin", week.weekStart, "org_nope", env)).toBeNull();

    const hw = await world("healthy");
    const hweek = await draftWeek(hw);
    await h.db.update(s.dishes).set({ description: "Lemon" }).where(eq(s.dishes.id, hw.dish(0, 0).id));
    await menu.saveWeek(h.db, { menuWeekId: hweek.id, expectedUpdatedAt: hweek.updatedAt, items: [item(hw, 0, 0)] });
    await menu.markReady(h.db, hweek.id);
    await menu.release(h.db, hweek.id);
    const meal = (await menu.getPublishedWeek(h.db, "healthy", hweek.weekStart, null, env))!;
    expect(meal).toMatchObject({ ordering: "quantity", theme: DEFAULT_MEAL_TYPES.healthy });
    expect(meal.items[0]).toMatchObject({ nutrition: null, facts: ["fact: Lemon"] });
  });
});

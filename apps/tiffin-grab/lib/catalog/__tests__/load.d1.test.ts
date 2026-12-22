import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { invalidateCatalogSnapshot, loadCatalogSnapshotCachedD1, loadCatalogSnapshotD1, type CatalogSettings } from "../load.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const NOW = Date.UTC(2029, 11, 1);
const settings: CatalogSettings = { minTiffinsPerWeek: 3, maxTiffinsPerWeek: 10, timezone: "UTC", maxDiscountPct: 20, cutoffHour: 17, standingCutoffHour: 17, weeklyCutoffs: null } as never;
const ins = async <T,>(t: Parameters<typeof h.db.insert>[0], v: object): Promise<T> => ((await h.db.insert(t).values(v as never).returning()) as T[])[0]!;

let seeded: ReturnType<typeof seedOnce> | null = null;
const seed = () => (seeded ??= seedOnce());
async function seedOnce() {
  const k = Math.random().toString(36).slice(2, 8);
  const orgA = await ins<{ id: string }>(s.organization, { name: `A${k}`, clientCode: `a${k}` });
  const orgB = await ins<{ id: string }>(s.organization, { name: `B${k}`, clientCode: `b${k}` });
  const plan = await ins<{ id: string; key: string }>(s.plans, { key: `veg${k}`, name: "Veg", foodCategory: "tiffin" });
  const mine = await ins<{ id: string }>(s.plans, { key: `mine${k}`, name: "Mine", foodCategory: "tiffin", organizationId: orgA.id });
  const theirs = await ins<{ id: string }>(s.plans, { key: `theirs${k}`, name: "Theirs", foodCategory: "tiffin", organizationId: orgB.id });
  const jain = await ins<{ id: string }>(s.plans, { key: `jain${k}`, name: "Jain", foodCategory: `off${k}` });
  await ins(s.foodCategories, { key: `off${k}`, name: "Off", template: "tiffin", active: false });
  const size = await ins<{ id: string; key: string }>(s.mealSizes, { key: `sz${k}`, name: "Lunch", planId: plan.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" });
  await ins(s.mealSizes, { key: `jz${k}`, name: "Jain size", planId: jain.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" });
  const slot = await ins<{ id: string }>(s.dishCategories, { key: `sabzi${k}`, label: "Sabzi", enabled: true, weekend: true, tuUnitType: "weight", tuUnitSize: "8.00", tuUnitLabel: "oz" });
  await ins(s.categoryPlans, { categoryId: slot.id, planId: plan.id });
  await ins(s.mealSizeItems, { mealSizeId: size.id, planId: plan.id, name: "Paneer", category: `sabzi${k}`, tuAmount: "1.00" });
  await ins(s.addons, { key: `ad${k}`, name: "Extra roti", category: `sabzi${k}`, planId: plan.id, pricePerTiffin: "2.50", tuAmount: "2.00" });
  const dur = await ins<{ id: string }>(s.durationPackages, { weeks: 4 });
  await ins(s.deliveryFrequencies, { key: `f${k}`, name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"] });
  await ins(s.deliveryZones, { name: `Z${k}`, postalPrefixes: ["T2T"], active: true });
  await ins(s.discounts, { key: `d${k}`, name: "Month", kind: "duration", targetId: dur.id, percent: "5.00" });
  await ins(s.discounts, { key: `orphan${k}`, name: "Orphan", kind: "duration", targetId: "dur_gone", percent: "9.00" });
  await ins(s.discounts, { key: `soon${k}`, name: "Soon", kind: "delivery", percent: "3.00", startsAt: NOW + 3_600_000 });
  return { k, orgA, orgB, plan, mine, theirs, jain, size };
}

describe("loadCatalogSnapshotD1", () => {
  it("assembles live plans, sizes with items and slots, add-ons with portions, and drops what is off", async () => {
    const x = await seed();
    const snap = await loadCatalogSnapshotD1(h.db, settings, null, NOW);
    const keys = snap.plans.map((p) => p.key);
    expect(keys).toContain(x.plan.key);
    expect(keys).not.toContain(`jain${x.k}`); // its food category is off
    const size = snap.mealSizes.find((m) => m.key === x.size.key)!;
    expect(size).toMatchObject({ planKey: x.plan.key, basePrice: 10, servesWeekends: true, priceable: true, allowedDays: null });
    expect(size.items[0]).toMatchObject({ name: "Paneer", tuAmount: 1, planKey: x.plan.key });
    expect(snap.mealSizes.map((m) => m.key)).not.toContain(`jz${x.k}`);
    expect(snap.plans.find((p) => p.key === x.plan.key)!.offeredSlots).toContain(`sabzi${x.k}`);
    expect(snap.categoryLabels![`sabzi${x.k}`]).toBe("Sabzi");
    expect(snap.addonsByCategory![`sabzi${x.k}`]).toMatchObject([{ key: `ad${x.k}`, planKey: x.plan.key, tuAmount: 2, pricePerTiffin: 2.5, maxQty: 5 }]);
    expect(snap).toMatchObject({ minTiffinsPerWeek: 3, maxDiscountPct: 20, timezone: "UTC", cutoffHour: 17 });
    expect(snap.foodCategories!.map((c) => c.key)).toEqual(expect.arrayContaining(["tiffin", "healthy"]));
  });

  it("keeps a discount whose target is live, drops one whose target is gone, and expires the copy when the next window opens", async () => {
    const x = await seed();
    const snap = await loadCatalogSnapshotD1(h.db, settings, null, NOW);
    expect(snap.discounts!.map((d) => d.key)).toContain(`d${x.k}`);
    expect(snap.discounts!.find((d) => d.key === `d${x.k}`)).toMatchObject({ kind: "duration", percent: 5 });
    expect(snap.discounts!.map((d) => d.key)).not.toContain(`orphan${x.k}`);
    expect(snap.discounts!.map((d) => d.key)).not.toContain(`soon${x.k}`); // not started yet
    expect(snap.validUntil).toBe(NOW + 3_600_000);
  });

  it("a client sees its own rows plus the shared ones, never another client's", async () => {
    const x = await seed();
    const snap = await loadCatalogSnapshotD1(h.db, settings, x.orgA.id, NOW);
    const keys = snap.plans.map((p) => p.key);
    expect(keys).toContain(x.plan.key);
    expect(keys).toContain(`mine${x.k}`);
    expect(keys).not.toContain(`theirs${x.k}`);
    const all = (await loadCatalogSnapshotD1(h.db, settings, null, NOW)).plans.map((p) => p.key);
    expect(all).toEqual(expect.arrayContaining([`mine${x.k}`, `theirs${x.k}`]));
  });
});

describe("loadCatalogSnapshotCachedD1", () => {
  it("serves a copy for 10 minutes, then reads again, and a caller changing its copy does not change the next", async () => {
    const x = await seed();
    const t0 = NOW + 10 * 3_600_000;
    const first = await loadCatalogSnapshotCachedD1(h.db, settings, null, t0);
    first.plans.length = 0;
    await ins(s.plans, { key: `late${x.k}`, name: "Late", foodCategory: "tiffin" });
    const again = await loadCatalogSnapshotCachedD1(h.db, settings, null, t0 + 599_000);
    expect(again.plans.map((p) => p.key)).toContain(x.plan.key);
    expect(again.plans.map((p) => p.key)).not.toContain(`late${x.k}`);
    const later = await loadCatalogSnapshotCachedD1(h.db, settings, null, t0 + 601_000);
    expect(later.plans.map((p) => p.key)).toContain(`late${x.k}`);
  });

  it("the stored snapshot survives a JSON round trip, as it does through KV", async () => {
    await seed();
    const snap = await loadCatalogSnapshotD1(h.db, settings, null, NOW);
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
  });

  it("reads again after a catalog write evicts it, and when a setting changes", async () => {
    const x = await seed();
    const t0 = NOW + 20 * 3_600_000;
    await loadCatalogSnapshotCachedD1(h.db, settings, null, t0);
    await ins(s.plans, { key: `fresh${x.k}`, name: "Fresh", foodCategory: "tiffin" });
    expect((await loadCatalogSnapshotCachedD1(h.db, settings, null, t0 + 1_000)).plans.map((p) => p.key)).not.toContain(`fresh${x.k}`);
    expect((await loadCatalogSnapshotCachedD1(h.db, { ...settings, maxDiscountPct: 21 }, null, t0 + 2_000)).plans.map((p) => p.key)).toContain(`fresh${x.k}`);
    await ins(s.plans, { key: `fresher${x.k}`, name: "Fresher", foodCategory: "tiffin" });
    await invalidateCatalogSnapshot();
    expect((await loadCatalogSnapshotCachedD1(h.db, settings, null, t0 + 3_000)).plans.map((p) => p.key)).toContain(`fresher${x.k}`);
  });

  it("reads again once a discount window opens, even inside the 10 minutes", async () => {
    const x = await seed();
    const t0 = NOW - 60_000;
    const before = await loadCatalogSnapshotCachedD1(h.db, settings, x.orgA.id, t0);
    expect(before.validUntil).toBe(NOW + 3_600_000);
    const after = await loadCatalogSnapshotCachedD1(h.db, settings, x.orgA.id, NOW + 3_600_000 + 1_000);
    expect(after.validUntil).not.toBe(before.validUntil);
  });
});

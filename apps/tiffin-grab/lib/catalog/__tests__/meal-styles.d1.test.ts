import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { catalogResourcePageData } from "../catalog.page-data.d1";
import { createMealSize, createMealStyle, createPlan, deleteMealStyle, updateDeliveryFrequency, updateMealSize, updateMealStyle } from "../catalog.service.d1";
import { loadCatalogSnapshotD1, type CatalogSettings } from "../load.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let planId: string;
const size = (key: string, mealStyle?: string) => ({
  key, name: key, tier: "medium", planId, kcalMin: 1, kcalMax: 2, basePrice: "10", mealStyle, items: [{ category: "sabzi", planId, tuAmount: "1", role: "main" }],
});
const snapshot = () => loadCatalogSnapshotD1(h.db, { timezone: "UTC" } as CatalogSettings);

beforeAll(async () => {
  h = await openD1();
  planId = (await createPlan(h.db, "all", { key: "veg", name: "Veg", foodCategory: "tiffin", allowedStartDays: ["mon"] })).id;
  const [cat] = await h.db.insert(s.dishCategories).values({ key: "sabzi", label: "Sabzi", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: cat!.id, planId } as never);
});
afterAll(async () => { await h.close(); });

describe("meal styles", () => {
  it("puts a size with no style in Tiffins, sells a style's sizes, and takes them off when the style is retired", async () => {
    await createMealSize(h.db, "all", size("thali"));
    const bowls = await createMealStyle(h.db, "all", { key: "bowls", name: "Bowls", icon: "soup", sortOrder: "1" });
    const bowl = await createMealSize(h.db, "all", size("rajma_bowl", "bowls"));

    const on = await snapshot();
    expect(on.mealStyles!.map((x) => x.key)).toEqual(["tiffins", "bowls"]);
    expect(Object.fromEntries(on.mealSizes.map((m) => [m.key, m.mealStyle]))).toEqual({ thali: "tiffins", rajma_bowl: "bowls" });

    await deleteMealStyle(h.db, "all", bowls.id);
    const off = await snapshot();
    expect(off.mealStyles!.map((x) => x.key)).toEqual(["tiffins"]);
    expect(off.mealSizes.map((m) => m.key)).toEqual(["thali"]);

    await updateMealStyle(h.db, "all", bowls.id, { active: true });
    await updateMealSize(h.db, "all", bowl.id, { basePrice: "12" });
    expect((await snapshot()).mealSizes.find((m) => m.key === "rajma_bowl")).toMatchObject({ mealStyle: "bowls", basePrice: 12 });
  });

  it("refuses an unknown style and a changed key", async () => {
    await expect(createMealSize(h.db, "all", size("x", "nope"))).rejects.toThrow(/Unknown meal style/);
    const wraps = await createMealStyle(h.db, "all", { key: "wraps", name: "Wraps" });
    await expect(updateMealStyle(h.db, "all", wraps.id, { key: "rolls" })).rejects.toThrow(/key cannot change/);
  });

  it("filters the dashboard's meal sizes by style, unset ones under Tiffins", async () => {
    const names = async (mealStyle: string) => (await catalogResourcePageData(h.db, "all", "meal-sizes", { mealStyle }, { timezone: "UTC", currency: "CAD" }))!.rows.map((r) => r.key);
    expect(await names("tiffins")).toEqual(["thali"]);
    expect(await names("bowls")).toEqual(["rajma_bowl"]);
  });

  it("lets a Tiffins row rename and reorder the built-in one", async () => {
    await createMealStyle(h.db, "all", { key: "tiffins", name: "Thalis", sortOrder: "9" });
    expect((await snapshot()).mealStyles!.map((x) => x.name)).toEqual(["Wraps", "Bowls", "Thalis"]);
  });

  it("keeps one delivery option in step with the style's days, off when it has none, and closed to the frequencies page", async () => {
    const option = async () => (await h.db.select().from(s.deliveryFrequencies)).filter((f) => f.mealStyle === "biryani");
    const style = await createMealStyle(h.db, "all", { key: "biryani", name: "Biryani", deliveryDays: ["sun"] });
    const [first] = await option();
    expect(first).toMatchObject({ name: "Biryani: Sun", weekdays: ["sun"], daysPerWeek: 1, foodCategory: "tiffin", active: true });
    await expect(updateDeliveryFrequency(h.db, "all", first!.id, { weekdays: ["mon"] })).rejects.toThrow(/belongs to a meal style/);

    await createMealSize(h.db, "all", size("biryani_bowl", "biryani"));
    const snap = await snapshot();
    expect(Object.fromEntries(snap.mealSizes.map((m) => [m.key, m.ownDelivery]))).toMatchObject({ biryani_bowl: true, thali: false });

    await updateMealStyle(h.db, "all", style.id, { deliveryDays: ["sun", "wed"] });
    expect(await option()).toMatchObject([{ id: first!.id, name: "Biryani: Wed and Sun", daysPerWeek: 2, active: true }]);
    await updateMealStyle(h.db, "all", style.id, { deliveryDays: [] });
    expect(await option()).toMatchObject([{ id: first!.id, active: false }]);
  });
});

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { catalogResourcePageData } from "../catalog.page-data.d1";
import { categoryRules } from "../category-rules";
import { createMealSize, createMealStyle, createPlan, deleteMealStyle, updateMealSize, updateMealStyle } from "../catalog.service.d1";
import { loadCatalogSnapshotD1, type CatalogSettings } from "../load.d1";
import { dietPlans } from "../types";

let h: Awaited<ReturnType<typeof openD1>>;
let veg: string, nonveg: string, vegThali: string, styleId: string;
const snapshot = () => loadCatalogSnapshotD1(h.db, { timezone: "UTC" } as CatalogSettings);
const sizeInput = (key: string, planId: string, eats: string[], mealStyle?: string) => ({
  key, name: key, tier: "medium", planId, kcalMin: 1, kcalMax: 2, basePrice: "10", mealStyle, items: eats.map((p) => ({ category: "sabzi", planId: p, tuAmount: "1", role: "main" })),
});
const section = (o: Record<string, unknown> = {}) => ({ key: "bowls", name: "Bowls", template: "weekly", deliveryDays: ["sun"], prices: { [veg]: "12", [nonveg]: "14.5" }, minUnitsPerWeek: "3", maxUnitsPerWeek: "10", ...o });
const ownPlans = async () => Object.fromEntries((await h.db.select().from(s.plans).where(eq(s.plans.foodCategory, "bowls"))).map((p) => [p.key, p]));
const release = (key: string) => h.db.insert(s.menuWeeks).values({ foodCategory: key, weekStart: "2026-12-28", orderCutoff: 1, status: "released" } as never);

beforeAll(async () => {
  h = await openD1();
  veg = (await createPlan(h.db, "all", { key: "veg", name: "Veg", foodCategory: "tiffin", allowedStartDays: ["mon"] })).id;
  nonveg = (await createPlan(h.db, "all", { key: "nonveg", name: "Non-Veg", foodCategory: "tiffin", allowedStartDays: ["mon"] })).id;
  const [cat] = await h.db.insert(s.dishCategories).values({ key: "sabzi", label: "Sabzi", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values([{ categoryId: cat!.id, planId: veg }, { categoryId: cat!.id, planId: nonveg }] as never);
  vegThali = (await createMealSize(h.db, "all", sizeInput("thali", veg, [veg]))).id;
  await createMealSize(h.db, "all", sizeInput("nv_thali", nonveg, [nonveg, veg]));
});
afterAll(async () => { await h.close(); });

describe("weekly sections", () => {
  it("says what is missing instead of half-creating a section", async () => {
    await expect(createMealStyle(h.db, "all", section({ deliveryDays: [] }))).rejects.toThrow(/one or two delivery days/);
    await expect(createMealStyle(h.db, "all", section({ prices: {} }))).rejects.toThrow(/Set a price/);
    await expect(createMealStyle(h.db, "all", section({ minUnitsPerWeek: "12" }))).rejects.toThrow();
    await expect(createMealStyle(h.db, "all", section({ key: "tiffins", name: "Tiffins" }))).rejects.toThrow(/template can't change/);
    await expect(createMealStyle(h.db, "all", section({ key: "tiffin", name: "Tiffin" }))).rejects.toThrow(/already a food category/);
    expect(await h.db.select().from(s.mealStyles)).toEqual([]);
    expect(await ownPlans()).toEqual({});
  });

  it("sells nothing until its first menu is out, and leaves the thalis exactly as they were", async () => {
    const before = await snapshot();
    styleId = (await createMealStyle(h.db, "all", section())).id;
    const hidden = await snapshot();
    expect(hidden.plans).toEqual(before.plans);
    expect(hidden.mealSizes).toEqual(before.mealSizes);
    expect(hidden.frequencies).toEqual(before.frequencies);

    await release("bowls");
    const on = await snapshot();
    expect(dietPlans(on.plans)).toEqual(before.plans);
    expect(on.mealSizes.filter((m) => ["veg", "nonveg"].includes(m.planKey))).toEqual(before.mealSizes);
    expect(on.frequencies.filter((f) => f.foodCategory === "tiffin")).toEqual(before.frequencies);
  });

  it("gives each diet its own plan and price, non-veg also eating the veg bowls", async () => {
    const snap = await snapshot();
    expect(snap.plans.filter((p) => p.mealStyle === "bowls").map((p) => [p.key, p.name, p.dietPlanKey, p.offeredSlots]).sort()).toEqual([
      ["bowls_nonveg", "Non-Veg Bowls", "nonveg", ["bowls"]], ["bowls_veg", "Veg Bowls", "veg", ["bowls"]],
    ]);
    const sizes = Object.fromEntries(snap.mealSizes.filter((m) => m.mealStyle === "bowls").map((m) => [m.key, m]));
    expect(sizes.bowls_veg).toMatchObject({ basePrice: 12, ownDelivery: true });
    expect(sizes.bowls_nonveg).toMatchObject({ basePrice: 14.5, ownDelivery: true });
    expect(sizes.bowls_veg!.items.map((i) => i.planKey)).toEqual(["bowls_veg"]);
    expect(sizes.bowls_nonveg!.items.map((i) => i.planKey)).toEqual(["bowls_nonveg", "bowls_veg"]);
    expect(categoryRules(snap, "bowls")).toMatchObject({ ordering: "quantity", unit: "bowl", limits: { min: 3, max: 10 } });
    expect(snap.frequencies.filter((f) => f.foodCategory === "bowls")).toMatchObject([{ weekdays: ["sun"], mealStyle: "bowls" }]);
  });

  it("fills the form back in, offering only the diets to price", async () => {
    const page = (await catalogResourcePageData(h.db, "all", "meal-styles", {}, { timezone: "UTC", currency: "CAD" }))!;
    expect(page.rows[0]).toMatchObject({ template: "weekly", prices: { [veg]: 12, [nonveg]: 14.5 }, minUnitsPerWeek: 3, maxUnitsPerWeek: 10 });
    expect(page.dynamicOptions.prices!.map((o) => o.label).sort()).toEqual(["Non-Veg", "Veg"]);
  });

  it("changes prices and name in place, and stops selling a diet whose price is cleared", async () => {
    const ids = await ownPlans();
    await updateMealStyle(h.db, "all", styleId, section({ name: "Power Bowls", prices: { [veg]: "13", [nonveg]: "" } }));
    const after = await ownPlans();
    expect(after.bowls_veg).toMatchObject({ id: ids.bowls_veg!.id, name: "Veg Power Bowls", active: true });
    expect(after.bowls_nonveg).toMatchObject({ id: ids.bowls_nonveg!.id, active: false });
    expect((await snapshot()).mealSizes.find((m) => m.key === "bowls_veg")!.basePrice).toBe(13);
    await updateMealStyle(h.db, "all", styleId, section());
    expect((await ownPlans()).bowls_nonveg).toMatchObject({ id: ids.bowls_nonveg!.id, active: true });
  });

  it("saves its unit name and weeks per delivery, and blank goes back to the defaults", async () => {
    const slotUnit = async () => (await h.db.select().from(s.dishCategories).where(eq(s.dishCategories.key, "bowls")))[0]!.tuUnitLabel;
    const form = async () => (await catalogResourcePageData(h.db, "all", "meal-styles", {}, { timezone: "UTC", currency: "CAD" }))!.rows[0];
    await updateMealStyle(h.db, "all", styleId, section({ unitLabel: " Box Meal ", maxWeeksPerDelivery: "3" }));
    expect(await form()).toMatchObject({ unitLabel: "box meal", maxWeeksPerDelivery: 3 });
    expect(categoryRules(await snapshot(), "bowls").unit).toBe("box meal");
    expect(await slotUnit()).toBe("box meal");
    // A patch without them (an older open tab) leaves them alone.
    await updateMealStyle(h.db, "all", styleId, section());
    expect(await form()).toMatchObject({ unitLabel: "box meal", maxWeeksPerDelivery: 3 });
    for (const bad of ["dish", "curry", "bowls", "b0wl"]) await expect(updateMealStyle(h.db, "all", styleId, section({ unitLabel: bad }))).rejects.toThrow();
    await expect(updateMealStyle(h.db, "all", styleId, section({ maxWeeksPerDelivery: "0" }))).rejects.toThrow();
    await updateMealStyle(h.db, "all", styleId, section({ unitLabel: "", maxWeeksPerDelivery: "" }));
    expect(await form()).toMatchObject({ unitLabel: null, maxWeeksPerDelivery: null });
    expect(categoryRules(await snapshot(), "bowls").unit).toBe("bowl");
    expect(await slotUnit()).toBe("bowl");
  });

  it("tells the Food categories page which categories Meal styles owns", async () => {
    const { rows } = (await catalogResourcePageData(h.db, "all", "food-categories", {}, { timezone: "UTC", currency: "CAD" }))!;
    expect(rows.find((r) => r.key === "bowls")).toMatchObject({ mealStyle: "bowls" });
  });

  it("retires and restores the whole section", async () => {
    await deleteMealStyle(h.db, "all", styleId);
    const off = await snapshot();
    expect(off.plans.map((p) => p.key).sort()).toEqual(["nonveg", "veg"]);
    expect(off.frequencies.filter((f) => f.mealStyle === "bowls")).toEqual([]);
    await updateMealStyle(h.db, "all", styleId, { active: true });
    expect((await snapshot()).plans).toHaveLength(4);
  });

  it("keeps sizes on the right side: none of its style on a thali plan, always its style on its own", async () => {
    await expect(createMealSize(h.db, "all", sizeInput("big", veg, [veg], "bowls"))).rejects.toThrow(/sold by the week/);
    await expect(updateMealSize(h.db, "all", vegThali, { mealStyle: "bowls" })).rejects.toThrow(/sold by the week/);
  });

  it("a blank sort order saves, on create and on edit", async () => {
    const { id } = await createMealStyle(h.db, "all", section({ key: "wraps", name: "Wraps", sortOrder: "" }));
    await updateMealStyle(h.db, "all", id, section({ name: "Wraps", sortOrder: "", key: undefined }));
    expect((await h.db.select().from(s.foodCategories).where(eq(s.foodCategories.key, "wraps")))[0]!.sortOrder).toBe(100);
  });

  it("switches template only while nobody has ordered it", async () => {
    await updateMealStyle(h.db, "all", styleId, { ...section(), template: "plans" });
    expect((await snapshot()).plans.map((p) => p.key).sort()).toEqual(["nonveg", "veg"]);
    await updateMealStyle(h.db, "all", styleId, section());
    expect((await snapshot()).plans).toHaveLength(4);

    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.key, "bowls_veg"));
    const [option] = await h.db.select().from(s.deliveryFrequencies).where(and(eq(s.deliveryFrequencies.foodCategory, "bowls"), eq(s.deliveryFrequencies.active, true)));
    await h.db.insert(s.orders).values({
      deploymentId: "BOWL1", fullName: "Asha", addressLine: "1 Main St", city: "Toronto", postalCode: "M5V 2T6", planId: size!.planId, mealSizeId: size!.id, frequencyId: option!.id, persons: 1, mealSlots: ["bowls"], durationWeeks: 4, startDate: "2027-01-03",
      status: "active", ordering: "quantity", unitsPerDelivery: [4], perTiffinPrice: "0", total: "0", pricingSnapshot: {}, tiffinCount: 16,
    } as never);
    await expect(updateMealStyle(h.db, "all", styleId, { ...section(), template: "plans" })).rejects.toThrow(/has orders/);
    await updateMealStyle(h.db, "all", styleId, section({ prices: { [veg]: "15" } }));
    expect((await snapshot()).mealSizes.find((m) => m.key === "bowls_veg")!.basePrice).toBe(15);
  });
});

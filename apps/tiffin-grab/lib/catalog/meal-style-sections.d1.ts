import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { DEFAULT_MEAL_STYLE } from "@/lib/catalog/meal-styles";
import { guard, type Stmt } from "@/lib/menu/batch.d1";
import { assertWeeklyLimits } from "./catalog.service.pure";
import { foodCategoryRef } from "./food-category-ref.d1";
import { templateOf } from "./templates";

/** What the Meal styles form sends for a weekly section, kept on the section's own category and meal sizes. */
export type SectionInput = { prices?: Record<string, number | null>; minUnitsPerWeek?: number | null; maxUnitsPerWeek?: number | null; unitLabel?: string | null; maxWeeksPerDelivery?: number | null };
export type SectionStyle = { key: string; name: string; active: boolean; template: "plans" | "weekly"; deliveryDays: string[] | null; sortOrder: number; icon: string | null };

const newCategoryId = makePublicId("fct");
const newPlanId = makePublicId("pln");
const newSizeId = makePublicId("msz");
const newItemId = makePublicId("msi");
const newSlotId = makePublicId("slt");

/** "Pure Vegetarian Plan" sells "Pure Vegetarian Bowls". */
const sectionName = (diet: string, style: string) => `${diet.replace(/\s+plan$/i, "")} ${style}`;

/** Any order of the style, in either template: its sizes carry the style's key. */
const STYLE_ORDERS = "SELECT 1 FROM orders o JOIN meal_sizes m ON m.id = o.meal_size_id WHERE m.meal_style = ?";
export const TEMPLATE_LOCKED = "This style has orders, so its template can't change. Retire it and add a new one.";
export const noStyleOrders = (key: string): Stmt => guard(`NOT EXISTS (${STYLE_ORDERS})`, [key]);

export async function assertTemplateChange(db: Db, key: string): Promise<void> {
  const [used] = await db.select({ id: s.orders.id }).from(s.orders).innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId)).where(eq(s.mealSizes.mealStyle, key)).limit(1);
  if (used) throw new ValidationError(TEMPLATE_LOCKED);
}

/** The diets a section can be priced for: active plans ordered by days (Veg, Non-Veg). */
export async function sectionDiets(db: Db) {
  const byDays = (await foodCategoryRef(db)).filter((c) => templateOf(c).ordering === "days").map((c) => c.key);
  return db.select().from(s.plans).where(and(eq(s.plans.active, true), inArray(s.plans.foodCategory, byDays)));
}

/** Whose dishes each diet eats besides its own, read from its meal sizes: Non-Veg sizes carry veg rows, so Non-Veg also gets the veg bowls. */
async function dietsEatenBy(db: Db): Promise<Map<string, Set<string>>> {
  const rows = await db.selectDistinct({ diet: s.mealSizes.planId, eats: s.mealSizeItems.planId }).from(s.mealSizeItems)
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.mealSizeItems.mealSizeId)).where(and(eq(s.mealSizes.active, true), eq(s.mealSizes.custom, false)));
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.diet, (out.get(r.diet) ?? new Set()).add(r.eats));
  return out;
}

/** Turns a section off with its style, or when the style goes back to size cards. Its plans hide with the category. */
export const sectionSwitch = (db: Db, key: string, active: boolean, stamp: { updatedAt: number; updatedBy: string | null }): Stmt =>
  db.update(s.foodCategories).set({ active, ...stamp } as never).where(eq(s.foodCategories.mealStyle, key));

/**
 * Everything a weekly section sells through: its own food category, one plan and one meal size per priced diet, and the dish category its
 * dishes go in. Safe to repeat: rows are matched by key, and nothing staff added by hand is removed.
 */
export async function sectionWrites(db: Db, style: SectionStyle, input: SectionInput, o: { now: number; actorId: string | null; renamed: boolean }): Promise<Stmt[]> {
  if (style.key === DEFAULT_MEAL_STYLE) throw new ValidationError("Tiffins sells meal plans, so its template can't change");
  const days = style.deliveryDays?.length ?? 0;
  if (days < 1 || days > 2) throw new ValidationError("Pick one or two delivery days");
  const [categories, diets, eats] = await Promise.all([foodCategoryRef(db), sectionDiets(db), dietsEatenBy(db)]);
  const stored = categories.find((c) => c.key === style.key);
  if (stored && stored.mealStyle !== style.key) throw new ValidationError(`"${style.name}" is already a food category. Use another name.`);
  const limits = {
    minUnitsPerWeek: input.minUnitsPerWeek === undefined ? stored?.minUnitsPerWeek ?? null : input.minUnitsPerWeek,
    maxUnitsPerWeek: input.maxUnitsPerWeek === undefined ? stored?.maxUnitsPerWeek ?? null : input.maxUnitsPerWeek,
  };
  assertWeeklyLimits({ template: "tiffin", mealStyle: style.key, ...limits });
  const unitLabel = input.unitLabel === undefined ? stored?.unitLabel ?? null : input.unitLabel;
  const maxWeeksPerDelivery = input.maxWeeksPerDelivery === undefined ? stored?.maxWeeksPerDelivery ?? null : input.maxWeeksPerDelivery;
  const unitOf = (name: string, label: string | null | undefined) => templateOf({ template: "tiffin", name, mealStyle: style.key, unitLabel: label }).unit;
  const unit = unitOf(style.name, unitLabel);

  const prices = input.prices ?? {};
  const unknown = Object.keys(prices).find((id) => !diets.some((d) => d.id === id));
  if (unknown) throw new ValidationError(`Unknown plan: ${unknown}`);
  const priced = diets.flatMap((d) => (prices[d.id] ? [{ diet: d, price: prices[d.id]!, key: `${style.key}_${d.key}` }] : []));
  if (!priced.length) throw new ValidationError("Set a price for at least one plan");

  const [ownPlans, ownSizes, [slot]] = await Promise.all([
    db.select().from(s.plans).where(inArray(s.plans.key, diets.map((d) => `${style.key}_${d.key}`))),
    db.select().from(s.mealSizes).where(inArray(s.mealSizes.key, diets.map((d) => `${style.key}_${d.key}`))),
    db.select({ id: s.dishCategories.id, unit: s.dishCategories.tuUnitLabel }).from(s.dishCategories).where(eq(s.dishCategories.key, style.key)).limit(1),
  ]);
  const taken = [...ownPlans.filter((p) => p.foodCategory !== style.key), ...ownSizes.filter((m) => m.mealStyle !== style.key)][0];
  if (taken) throw new ValidationError(`"${taken.name}" already uses this section's key. Use another name.`);
  const items = ownSizes.length ? await db.select().from(s.mealSizeItems).where(inArray(s.mealSizeItems.mealSizeId, ownSizes.map((m) => m.id))) : [];

  const stamp = { updatedAt: o.now, updatedBy: o.actorId };
  const born = { ...stamp, createdAt: o.now, createdBy: o.actorId };
  const slotId = slot?.id ?? newSlotId();
  // The kitchen's word follows a new unit name, unless staff gave the dish category their own.
  const relabel = !!stored && (stored.unitLabel ?? null) !== unitLabel && slot?.unit === unitOf(stored.name, stored.unitLabel);
  const planIdOf = new Map(priced.map((p) => [p.diet.id, ownPlans.find((x) => x.key === p.key)?.id ?? newPlanId()]));
  const category = { name: style.name, active: style.active, sortOrder: 100 + style.sortOrder, ...limits, unitLabel, maxWeeksPerDelivery, ...stamp };

  const stmts: Stmt[] = [
    db.insert(s.foodCategories).values({ ...born, ...category, id: newCategoryId(), key: style.key, template: "tiffin", mealStyle: style.key } as never)
      .onConflictDoUpdate({ target: s.foodCategories.key, set: category as never }),
    slot
      ? db.update(s.dishCategories).set({ enabled: true, ...(relabel && { tuUnitLabel: unit }), ...stamp } as never).where(eq(s.dishCategories.id, slot.id))
      : db.insert(s.dishCategories).values({ ...born, id: slotId, key: style.key, label: style.name, icon: style.icon, enabled: true, selectable: true, weekend: true, sortOrder: 100 + style.sortOrder, tuUnitType: "count", tuUnitSize: "1.00", tuUnitLabel: unit } as never),
    // The size cards this style had before it became a section.
    db.update(s.mealSizes).set({ active: false, ...stamp } as never).where(and(eq(s.mealSizes.mealStyle, style.key), notInArray(s.mealSizes.planId, sql`(select id from plans where food_category = ${style.key})`))),
    // A diet whose price was cleared is no longer sold.
    db.update(s.plans).set({ active: false, ...stamp } as never).where(eq(s.plans.foodCategory, style.key)),
  ];
  for (const p of priced) {
    const planId = planIdOf.get(p.diet.id)!;
    const name = sectionName(p.diet.name, style.name);
    const plan = ownPlans.find((x) => x.key === p.key);
    stmts.push(plan
      ? db.update(s.plans).set({ active: true, ...(o.renamed && { name }), ...stamp } as never).where(eq(s.plans.id, planId))
      : db.insert(s.plans).values({ ...born, id: planId, key: p.key, name, foodCategory: style.key, planType: "tiffin", dietPlanId: p.diet.id, allowedStartDays: style.deliveryDays, tagLabel: p.diet.tagLabel, tagColor: p.diet.tagColor, active: true } as never));
    stmts.push(db.insert(s.categoryPlans).values({ ...born, categoryId: slotId, planId } as never).onConflictDoNothing());
  }
  // After every plan exists: a Non-Veg size points at the veg plan too.
  for (const p of priced) {
    const planId = planIdOf.get(p.diet.id)!;
    const size = ownSizes.find((x) => x.key === p.key);
    const sizeId = size?.id ?? newSizeId();
    const basePrice = p.price.toFixed(2);
    const name = sectionName(p.diet.name, style.name);
    stmts.push(size
      ? db.update(s.mealSizes).set({ basePrice, active: true, ...(o.renamed && { name }), ...stamp } as never).where(eq(s.mealSizes.id, size.id))
      : db.insert(s.mealSizes).values({ ...born, id: sizeId, key: p.key, name, planId, mealStyle: style.key, tier: "medium", components: [style.name], kcalMin: 0, kcalMax: 0, basePrice, active: true } as never));
    const menus = [planId, ...priced.filter((x) => x !== p && eats.get(p.diet.id)?.has(x.diet.id)).map((x) => planIdOf.get(x.diet.id)!)];
    const have = new Set(items.filter((i) => i.mealSizeId === sizeId).map((i) => i.planId));
    menus.filter((id) => !have.has(id)).forEach((id, i) =>
      stmts.push(db.insert(s.mealSizeItems).values({ ...born, id: newItemId(), mealSizeId: sizeId, name: style.name, label: style.name, category: style.key, planId: id, tuAmount: "1.00", sortOrder: have.size + i, role: "main" } as never)));
  }
  return stmts;
}

/** The form's values for each weekly section: weekly limits, unit name, weeks a delivery may hold and the price per diet. */
export async function sectionFormValues(db: Db, keys: string[]): Promise<Map<string, Required<SectionInput>>> {
  if (!keys.length) return new Map();
  const [categories, sizes] = await Promise.all([
    db.select({ key: s.foodCategories.mealStyle, min: s.foodCategories.minUnitsPerWeek, max: s.foodCategories.maxUnitsPerWeek, unitLabel: s.foodCategories.unitLabel, maxWeeksPerDelivery: s.foodCategories.maxWeeksPerDelivery }).from(s.foodCategories).where(inArray(s.foodCategories.mealStyle, keys)),
    db.select({ category: s.plans.foodCategory, diet: s.plans.dietPlanId, price: s.mealSizes.basePrice, key: s.mealSizes.key, planKey: s.plans.key }).from(s.mealSizes)
      .innerJoin(s.plans, eq(s.plans.id, s.mealSizes.planId)).where(and(inArray(s.plans.foodCategory, keys), eq(s.plans.active, true))),
  ]);
  return new Map(categories.map((c) => [c.key!, {
    minUnitsPerWeek: c.min, maxUnitsPerWeek: c.max, unitLabel: c.unitLabel, maxWeeksPerDelivery: c.maxWeeksPerDelivery,
    prices: Object.fromEntries(sizes.flatMap((x) => (x.category === c.key && x.diet && x.key === x.planKey ? [[x.diet, Number(x.price)]] : []))),
  }]));
}

import { NotFoundError, ValidationError, cutoffMsFor } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { SQLiteTableWithColumns } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import { RESOURCES, slug } from "@/lib/catalog/resource-config";
import { dayList, WEEK_DAYS, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { DEFAULT_MEAL_STYLE } from "@/lib/catalog/meal-styles";
import { templateOf } from "@/lib/catalog/templates";
import { ConflictError } from "@/lib/errors";
import {
  emptyActiveCompositionMessage,
  maxTuBelowBaseMessage,
  unknownPlanCategoryMessage,
} from "@/lib/menu/admin-config-guards";
import { chunks, commit, guard, type AuditHook, type Stmt } from "@/lib/menu/batch.d1";
import { forPlan } from "@/lib/menu/dish-categories.d1";
import { categoryCountsFromItems } from "@/lib/menu/pick-size";
import { ONGOING } from "@/lib/orders/status";
import { parsePatch } from "@/lib/services/parse-patch";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import { assertWeeklyLimits } from "./catalog.service.pure";
import { assertFoodCategory, foodCategoryRef } from "./food-category-ref.d1";
import { assertTemplateChange, noStyleOrders, sectionSwitch, sectionWrites, TEMPLATE_LOCKED, type SectionInput, type SectionStyle } from "./meal-style-sections.d1";

export { assertWeeklyLimits };

export type CatalogEffects = {
  actorId?: string | null;
  now?: number;
  evictDerived?: () => Promise<void>;
  evictMealSize?: () => Promise<void>;
  audit?: AuditHook;
};

type CompositionItemInput = {
  name?: string;
  category: string;
  planId: string;
  tuAmount: string;
  maxTuAmount?: string | null;
  role?: "main" | "side_1" | "side_2";
};

const ITEM_ROWS_PER_INSERT = 6;
const conflict = () => new ConflictError("This catalog item just changed. Reload and try again.");
const nextStamp = (fx: CatalogEffects, prevUpdatedAt = 0) => Math.max(fx.now ?? Date.now(), prevUpdatedAt + 1);

function canTouchOrg(visible: Visible, orgId: string | null): boolean {
  if (noVisibleOrgs(visible)) return false;
  if (orgId == null) return visible === "all";
  return visible === "all" || visible.includes(orgId);
}

/** New catalog rows are shared by every client, so an organizationId in the input must never decide who may add one. */
function assertCanCreateShared(visible: Visible): void {
  if (!canTouchOrg(visible, null)) throw new NotFoundError("Catalog item not found");
}

function toFixedOrSame(v: unknown, decimals = 2) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v === "number") return v.toFixed(decimals);
  return String(v);
}

async function resolvePlanIdD1(db: Db, value: string): Promise<string> {
  const [row] = await db
    .select({ id: s.plans.id })
    .from(s.plans)
    .where(or(eq(s.plans.id, value), eq(s.plans.key, value)))
    .limit(1);
  if (!row) throw new ValidationError(`Unknown plan: ${value}`);
  return row.id;
}

export async function resolveCompositionRowsD1(
  db: Db,
  items: Pick<CompositionItemInput, "category" | "planId" | "tuAmount" | "maxTuAmount" | "role">[],
): Promise<{ components: string[]; rows: Omit<typeof s.mealSizeItems.$inferInsert, "mealSizeId">[] }> {
  const itemPlanIds = await Promise.all(items.map((i) => resolvePlanIdD1(db, i.planId)));
  const catsByPlan = new Map(
    await Promise.all([...new Set(itemPlanIds)].map(async (pid) => [pid, await forPlan(db, pid)] as const)),
  );
  const newItemId = makePublicId("msi");
  const rows = items.map((item, index) => {
    const planId = itemPlanIds[index]!;
    const label = catsByPlan.get(planId)?.find((c) => c.key === item.category)?.label;
    if (!label) throw new ValidationError(unknownPlanCategoryMessage(item.category));
    return {
      id: newItemId(),
      name: label,
      category: item.category,
      planId,
      label,
      tuAmount: item.tuAmount,
      maxTuAmount: item.maxTuAmount ?? null,
      sortOrder: index,
      role: item.role ?? "main",
    };
  });
  return { components: rows.map((r) => r.label), rows };
}

// Generic conditional write helpers for single-table catalog resources.

type CatalogTable = SQLiteTableWithColumns<any>;

async function readVisibleRow<T extends { id: string; organizationId: string | null; updatedAt: number }>(
  db: Db,
  table: CatalogTable,
  visible: Visible,
  id: string,
): Promise<T> {
  const [row] = await db.select().from(table).where(eq(table.id, id)).limit(1);
  if (!row || !canTouchOrg(visible, (row.organizationId as string | null) ?? null)) {
    throw new NotFoundError(`Not found: ${id}`);
  }
  return row as unknown as T;
}

async function guardedUpdate<T extends { id: string; organizationId: string | null; updatedAt: number }>(
  db: Db,
  table: CatalogTable,
  tableSqlName: string,
  visible: Visible,
  id: string,
  patch: Record<string, unknown>,
  fx: CatalogEffects,
  extraGuards: Stmt[] = [],
  onGuard: () => Error = conflict,
): Promise<T> {
  const existing = await readVisibleRow<T>(db, table, visible, id);
  const now = nextStamp(fx, existing.updatedAt);
  // A row never changes client on update: the client is set at create, where it is checked against `visible`.
  const { organizationId: _client, ...safe } = patch;
  await commit(
    db,
    [
      guard(`EXISTS (SELECT 1 FROM ${tableSqlName} WHERE id = ? AND updated_at = ? AND organization_id IS ?)`, [id, existing.updatedAt, existing.organizationId ?? null]),
      ...extraGuards,
      db
        .update(table)
        .set({ ...safe, updatedAt: now, updatedBy: fx.actorId ?? null } as never)
        .where(eq(table.id, id)),
    ],
    onGuard,
  );
  await fx.audit?.({ entity: tableSqlName, entityPublicId: id, operation: "update", changes: safe });
  return readVisibleRow<T>(db, table, visible, id);
}

// ---- plans ----

const newPlanId = makePublicId("pln");

export async function createPlan(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const { planType: _ignored, ...rest } = RESOURCES.plans.schema.parse(values) as {
    foodCategory: string;
    planType?: unknown;
  } & Record<string, unknown>;
  const { template } = await assertFoodCategory(db, rest.foodCategory);
  const id = newPlanId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.plans).values({
        ...rest,
        id,
        planType: template,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create plan"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "plans", entityPublicId: id, operation: "create", changes: rest });
  return readVisibleRow<typeof s.plans.$inferSelect>(db, s.plans, visible, id);
}

export async function updatePlan(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const existing = await readVisibleRow<typeof s.plans.$inferSelect>(db, s.plans, visible, id);
  const parsed = parsePatch(RESOURCES.plans.schema, patch);
  const { planType: _ignored, ...rest } = parsed as { foodCategory?: string; planType?: unknown } & Record<string, unknown>;
  const key = rest.foodCategory === undefined ? existing.foodCategory : String(rest.foodCategory);
  const { template } = await assertFoodCategory(db, key);
  const categoryChanged = key !== existing.foodCategory;
  if (categoryChanged) {
    const [used] = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.planId, id)).limit(1);
    if (used) throw new ValidationError("This plan has orders, so its food category cannot change");
  }
  const extraGuards = categoryChanged
    ? [guard("NOT EXISTS (SELECT 1 FROM orders WHERE plan_id = ?)", [id])]
    : [];
  const updated = await guardedUpdate<typeof s.plans.$inferSelect>(
    db,
    s.plans,
    "plans",
    visible,
    id,
    { ...rest, planType: template },
    fx,
    extraGuards,
    () => new ValidationError("Could not update plan"),
  );
  await fx.evictDerived?.();
  return updated;
}

export async function deletePlan(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updatePlan(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- delivery frequencies ----

const newFreqId = makePublicId("frq");

export async function createDeliveryFrequency(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const parsed = RESOURCES["delivery-frequencies"].schema.parse(values) as { foodCategory: string } & Record<string, unknown>;
  await assertFoodCategory(db, parsed.foodCategory);
  const id = newFreqId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.deliveryFrequencies).values({
        ...parsed,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create delivery frequency"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "delivery_frequencies", entityPublicId: id, operation: "create", changes: parsed });
  return readVisibleRow<typeof s.deliveryFrequencies.$inferSelect>(db, s.deliveryFrequencies, visible, id);
}

export async function updateDeliveryFrequency(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const parsed = parsePatch(RESOURCES["delivery-frequencies"].schema, patch);
  const existing = await readVisibleRow<typeof s.deliveryFrequencies.$inferSelect>(db, s.deliveryFrequencies, visible, id);
  const changes = (k: "weekdays" | "foodCategory" | "active") => parsed[k] !== undefined && JSON.stringify(parsed[k]) !== JSON.stringify(existing[k]);
  if (existing.mealStyle && (changes("weekdays") || changes("foodCategory") || changes("active"))) throw new ValidationError("This option belongs to a meal style. Change its delivery days in Meal styles.");
  if (parsed.foodCategory !== undefined) await assertFoodCategory(db, String(parsed.foodCategory));
  const updated = await guardedUpdate<typeof s.deliveryFrequencies.$inferSelect>(
    db,
    s.deliveryFrequencies,
    "delivery_frequencies",
    visible,
    id,
    parsed,
    fx,
  );
  await fx.evictDerived?.();
  return updated;
}

export async function deleteDeliveryFrequency(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateDeliveryFrequency(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- duration packages ----

const newDurationId = makePublicId("dur");

export async function createDurationPackage(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const parsed = RESOURCES["duration-packages"].schema.parse(values);
  const id = newDurationId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.durationPackages).values({
        ...parsed,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create duration package"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "duration_packages", entityPublicId: id, operation: "create", changes: parsed });
  return readVisibleRow<typeof s.durationPackages.$inferSelect>(db, s.durationPackages, visible, id);
}

export async function updateDurationPackage(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const parsed = parsePatch(RESOURCES["duration-packages"].schema, patch);
  const updated = await guardedUpdate<typeof s.durationPackages.$inferSelect>(
    db,
    s.durationPackages,
    "duration_packages",
    visible,
    id,
    parsed,
    fx,
  );
  await fx.evictDerived?.();
  return updated;
}

export async function deleteDurationPackage(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateDurationPackage(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- food categories ----

const newFoodCategoryId = makePublicId("fct");

export async function createFoodCategory(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const parsed = RESOURCES["food-categories"].schema.parse(values) as {
    template: PlanType;
    minUnitsPerWeek?: number | null;
    maxUnitsPerWeek?: number | null;
    baseDeliveryCharge?: string | null;
  } & Record<string, unknown>;
  assertWeeklyLimits({
    template: parsed.template,
    minUnitsPerWeek: parsed.minUnitsPerWeek ?? null,
    maxUnitsPerWeek: parsed.maxUnitsPerWeek ?? null,
  });
  const id = newFoodCategoryId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.foodCategories).values({
        ...parsed,
        baseDeliveryCharge: toFixedOrSame(parsed.baseDeliveryCharge, 2),
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create food category"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "food_categories", entityPublicId: id, operation: "create", changes: parsed });
  return readVisibleRow<typeof s.foodCategories.$inferSelect>(db, s.foodCategories, visible, id);
}

export async function updateFoodCategory(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const existing = await readVisibleRow<typeof s.foodCategories.$inferSelect>(db, s.foodCategories, visible, id);
  if ((patch.key !== undefined && patch.key !== existing.key) || (patch.template !== undefined && patch.template !== existing.template)) {
    throw new ValidationError("A food category's key and template cannot change");
  }
  const parsed = parsePatch(RESOURCES["food-categories"].schema, patch) as {
    minUnitsPerWeek?: number | null;
    maxUnitsPerWeek?: number | null;
    baseDeliveryCharge?: string | null;
  } & Record<string, unknown>;
  if (parsed.minUnitsPerWeek !== undefined || parsed.maxUnitsPerWeek !== undefined) {
    assertWeeklyLimits({
      template: existing.template,
      mealStyle: existing.mealStyle,
      minUnitsPerWeek: parsed.minUnitsPerWeek === undefined ? existing.minUnitsPerWeek : parsed.minUnitsPerWeek,
      maxUnitsPerWeek: parsed.maxUnitsPerWeek === undefined ? existing.maxUnitsPerWeek : parsed.maxUnitsPerWeek,
    });
  }
  if ("baseDeliveryCharge" in parsed) parsed.baseDeliveryCharge = toFixedOrSame(parsed.baseDeliveryCharge, 2);
  const updated = await guardedUpdate<typeof s.foodCategories.$inferSelect>(
    db,
    s.foodCategories,
    "food_categories",
    visible,
    id,
    parsed,
    fx,
  );
  await fx.evictDerived?.();
  return updated;
}

export async function deleteFoodCategory(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateFoodCategory(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- meal styles ----

const newMealStyleId = makePublicId("mst");

type StyleRow = SectionStyle & { organizationId: string | null };

/** Keeps the style's own delivery option in step with its days: one per food category that orders by days (a weekly section: its own category), off when it has none. */
async function styleOptionWrites(db: Db, style: StyleRow, fx: CatalogEffects): Promise<Stmt[]> {
  const now = fx.now ?? Date.now();
  const by = fx.actorId ?? null;
  const weekdays = WEEK_DAYS.filter((d) => style.deliveryDays?.includes(d)) as DayOfWeek[];
  const off = db.update(s.deliveryFrequencies).set({ active: false, updatedAt: now, updatedBy: by } as never).where(eq(s.deliveryFrequencies.mealStyle, style.key));
  if (!weekdays.length) return [off];
  const categories = style.template === "weekly" ? [{ key: style.key, name: style.name }] : (await foodCategoryRef(db)).filter((c) => templateOf(c).ordering === "days");
  return [off, ...categories.map((c) => {
    const values = { name: `${style.name}: ${dayList(weekdays)}${categories.length > 1 ? ` (${c.name})` : ""}`, weekdays, daysPerWeek: weekdays.length, active: style.active, updatedAt: now, updatedBy: by };
    return db
      .insert(s.deliveryFrequencies)
      .values({ ...values, id: newFreqId(), key: `style_${style.key}_${c.key}`, foodCategory: c.key, mealStyle: style.key, organizationId: style.organizationId, createdAt: now, createdBy: by } as never)
      .onConflictDoUpdate({ target: s.deliveryFrequencies.key, set: values as never });
  })];
}

/** A field left blank parses to undefined, which the database skips; dropped here so it cannot blank out a default or the stored value either. */
const splitSection = (parsed: Record<string, unknown>) => {
  const { prices, minUnitsPerWeek, maxUnitsPerWeek, unitLabel, maxWeeksPerDelivery, ...rest } = parsed;
  const style = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  return { style, section: { prices, minUnitsPerWeek, maxUnitsPerWeek, unitLabel, maxWeeksPerDelivery } as SectionInput };
};

export async function createMealStyle(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const { style: parsed, section } = splitSection(RESOURCES["meal-styles"].schema.parse(values));
  const id = newMealStyleId();
  const now = fx.now ?? Date.now();
  const row = { icon: null, sortOrder: 0, active: true, template: "plans", deliveryDays: null, ...parsed, organizationId: null } as unknown as StyleRow;
  await commit(
    db,
    [
      db.insert(s.mealStyles).values({
        ...parsed,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
      ...(row.template === "weekly" ? await sectionWrites(db, row, section, { now, actorId: fx.actorId ?? null, renamed: false }) : []),
      ...(row.deliveryDays?.length ? await styleOptionWrites(db, row, fx) : []),
    ],
    () => new ValidationError("Could not create meal style"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "meal_styles", entityPublicId: id, operation: "create", changes: parsed });
  return readVisibleRow<typeof s.mealStyles.$inferSelect>(db, s.mealStyles, visible, id);
}

export async function updateMealStyle(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const existing = await readVisibleRow<typeof s.mealStyles.$inferSelect>(db, s.mealStyles, visible, id);
  // Meal sizes point at the key.
  if (patch.key !== undefined && patch.key !== existing.key) throw new ValidationError("A meal style's key cannot change");
  const { style: parsed, section } = splitSection(parsePatch(RESOURCES["meal-styles"].schema, patch));
  const next = { ...existing, ...parsed } as StyleRow;
  const switched = next.template !== existing.template;
  if (switched) await assertTemplateChange(db, existing.key);
  const stamp = { updatedAt: fx.now ?? Date.now(), updatedBy: fx.actorId ?? null };
  const writes: Stmt[] = switched ? [noStyleOrders(existing.key)] : [];
  // Retire and restore send no prices: the section only goes off or on.
  if (next.template === "weekly" && (switched || section.prices !== undefined)) writes.push(...(await sectionWrites(db, next, section, { now: stamp.updatedAt, actorId: stamp.updatedBy, renamed: next.name !== existing.name })));
  else writes.push(sectionSwitch(db, existing.key, next.template === "weekly" && next.active, stamp));
  writes.push(...(await styleOptionWrites(db, next, fx)));
  const updated = await guardedUpdate<typeof s.mealStyles.$inferSelect>(db, s.mealStyles, "meal_styles", visible, id, parsed, fx, writes, switched ? () => new ConflictError(TEMPLATE_LOCKED) : conflict);
  await fx.evictDerived?.();
  return updated;
}

export async function deleteMealStyle(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateMealStyle(db, visible, id, { active: false }, fx);
  return 1;
}

/** The style a size is saved with. A size on a weekly section's plan always carries that section's style, and no other size may. */
async function styleForSize(db: Db, planId: string, key: unknown): Promise<unknown> {
  const [plan] = await db.select({ section: s.foodCategories.mealStyle }).from(s.plans).innerJoin(s.foodCategories, eq(s.foodCategories.key, s.plans.foodCategory)).where(eq(s.plans.id, planId)).limit(1);
  if (plan?.section) return plan.section;
  if (key == null || key === DEFAULT_MEAL_STYLE) return key;
  const [row] = await db.select({ name: s.mealStyles.name, template: s.mealStyles.template }).from(s.mealStyles).where(eq(s.mealStyles.key, String(key))).limit(1);
  if (!row) throw new ValidationError(`Unknown meal style: ${key}`);
  if (row.template === "weekly") throw new ValidationError(`${row.name} is sold by the week. Set its price in Meal styles, or pick one of its own plans here.`);
  return key;
}

// ---- meal sizes ----

const newMealSizeId = makePublicId("msz");

export async function createMealSize(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const { items = [], planId, basePrice, costPrice, ...rest } = RESOURCES["meal-sizes"].schema.parse(values) as {
    items?: CompositionItemInput[];
    planId: string;
    basePrice: number;
    costPrice?: number | null;
    active?: boolean;
  } & Record<string, unknown>;
  const resolvedPlanId = await resolvePlanIdD1(db, planId);
  rest.mealStyle = await styleForSize(db, resolvedPlanId, rest.mealStyle);
  const willBeActive = rest.active ?? true;
  if (items.length === 0 && willBeActive) throw new ValidationError(emptyActiveCompositionMessage());
  const maxTuErr = maxTuBelowBaseMessage(items);
  if (maxTuErr) throw new ValidationError(maxTuErr);

  const { components, rows } = await resolveCompositionRowsD1(db, items);
  const id = newMealSizeId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.mealSizes).values({
        ...rest,
        id,
        planId: resolvedPlanId,
        components,
        basePrice: Number(basePrice).toFixed(2),
        costPrice: costPrice == null ? null : Number(costPrice).toFixed(2),
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
      ...chunks(rows, ITEM_ROWS_PER_INSERT).map((part) =>
        db.insert(s.mealSizeItems).values(part.map((r) => ({ ...r, mealSizeId: id, createdAt: now, updatedAt: now })) as never),
      ),
    ],
    () => new ValidationError("Could not create meal size"),
  );
  await fx.evictMealSize?.();
  await fx.audit?.({ entity: "meal_sizes", entityPublicId: id, operation: "create", changes: { planId: resolvedPlanId, components } });
  return readVisibleRow<typeof s.mealSizes.$inferSelect>(db, s.mealSizes, visible, id);
}

export async function updateMealSize(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const existing = await readVisibleRow<typeof s.mealSizes.$inferSelect>(db, s.mealSizes, visible, id);
  if (existing.custom) throw new ValidationError("Custom meal sizes are managed by the backend, not Meal Sizes.");

  const { items, planId, basePrice, costPrice, ...rest } = parsePatch(RESOURCES["meal-sizes"].schema, patch) as {
    items?: CompositionItemInput[];
    planId?: string;
    basePrice?: number;
    costPrice?: number | null;
    active?: boolean;
  } & Record<string, unknown>;

  const { organizationId: _client, ...restSafe } = rest;
  const parentPatch: Record<string, unknown> = { ...restSafe };
  if (planId !== undefined) parentPatch.planId = await resolvePlanIdD1(db, planId);
  if (parentPatch.mealStyle !== undefined || parentPatch.planId !== undefined) {
    parentPatch.mealStyle = await styleForSize(db, String(parentPatch.planId ?? existing.planId), parentPatch.mealStyle === undefined ? existing.mealStyle : parentPatch.mealStyle);
  }
  if (basePrice !== undefined) parentPatch.basePrice = Number(basePrice).toFixed(2);
  if (costPrice !== undefined) parentPatch.costPrice = costPrice == null ? null : Number(costPrice).toFixed(2);

  const willBeActive = parentPatch.active !== undefined ? Boolean(parentPatch.active) : existing.active;
  let itemRows: Omit<typeof s.mealSizeItems.$inferInsert, "mealSizeId">[] | undefined;

  if (items !== undefined) {
    if (items.length === 0 && willBeActive) throw new ValidationError(emptyActiveCompositionMessage());
    const maxTuErr = maxTuBelowBaseMessage(items);
    if (maxTuErr) throw new ValidationError(maxTuErr);
    const resolved = await resolveCompositionRowsD1(db, items);
    parentPatch.components = resolved.components;
    itemRows = resolved.rows;
  } else if (willBeActive && !existing.active) {
    const existingItems = await db.select({ id: s.mealSizeItems.id }).from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, id)).limit(1);
    if (existingItems.length === 0) throw new ValidationError(emptyActiveCompositionMessage());
  }

  const now = nextStamp(fx, existing.updatedAt);
  const stmts: Stmt[] = [
    guard("EXISTS (SELECT 1 FROM meal_sizes WHERE id = ? AND updated_at = ? AND custom = 0 AND organization_id IS ?)", [id, existing.updatedAt, existing.organizationId ?? null]),
    db
      .update(s.mealSizes)
      .set({ ...parentPatch, updatedAt: now, updatedBy: fx.actorId ?? null } as never)
      .where(eq(s.mealSizes.id, id)),
  ];
  if (itemRows !== undefined) {
    const counts = categoryCountsFromItems(itemRows);
    stmts.push(
      db.delete(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, id)),
      ...chunks(itemRows, ITEM_ROWS_PER_INSERT).map((part) =>
        db.insert(s.mealSizeItems).values(part.map((r) => ({ ...r, mealSizeId: id, createdAt: now, updatedAt: now })) as never),
      ),
      db
        .update(s.orders)
        .set({ categoryCounts: counts, mealSlots: Object.keys(counts), updatedAt: now })
        .where(and(eq(s.orders.mealSizeId, id), inArray(s.orders.status, [...ONGOING]))),
    );
  }
  await commit(db, stmts, conflict);
  await fx.evictMealSize?.();
  await fx.audit?.({ entity: "meal_sizes", entityPublicId: id, operation: "update", changes: parentPatch });
  return readVisibleRow<typeof s.mealSizes.$inferSelect>(db, s.mealSizes, visible, id);
}

export async function deleteMealSize(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateMealSize(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- addons ----

const newAddonId = makePublicId("adn");

async function resolveAddonPlans(db: Db, parsed: Record<string, unknown>) {
  const out = { ...parsed };
  if (parsed.planId !== undefined) out.planId = parsed.planId == null ? null : await resolvePlanIdD1(db, String(parsed.planId));
  if (Array.isArray(parsed.fallbackPlanIds)) {
    const ids = await Promise.all((parsed.fallbackPlanIds as string[]).map((p) => resolvePlanIdD1(db, p)));
    out.fallbackPlanIds = ids.filter((pid, i) => pid !== out.planId && ids.indexOf(pid) === i);
  }
  if ("pricePerTiffin" in parsed) out.pricePerTiffin = toFixedOrSame(parsed.pricePerTiffin, 2);
  if ("tuAmount" in parsed) out.tuAmount = toFixedOrSame(parsed.tuAmount, 2);
  return out;
}

export async function createAddon(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const resolved = await resolveAddonPlans(db, RESOURCES.addons.schema.parse(values));
  const id = newAddonId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.addons).values({
        ...resolved,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create add-on"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "addons", entityPublicId: id, operation: "create", changes: resolved });
  return readVisibleRow<typeof s.addons.$inferSelect>(db, s.addons, visible, id);
}

export async function updateAddon(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const resolved = await resolveAddonPlans(db, parsePatch(RESOURCES.addons.schema, patch));
  const updated = await guardedUpdate<typeof s.addons.$inferSelect>(db, s.addons, "addons", visible, id, resolved, fx);
  await fx.evictDerived?.();
  return updated;
}

export async function deleteAddon(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateAddon(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- category cost rates ----

const newCostRateId = makePublicId("ccr");

async function resolveCostRateFields(db: Db, parsed: Record<string, unknown>) {
  const out = { ...parsed };
  if (parsed.planId !== undefined) out.planId = parsed.planId ? await resolvePlanIdD1(db, String(parsed.planId)) : null;
  if ("tu" in parsed) out.tu = toFixedOrSame(parsed.tu, 2);
  if ("costBase" in parsed) out.costBase = toFixedOrSame(parsed.costBase, 2);
  if ("costPerTu" in parsed) out.costPerTu = toFixedOrSame(parsed.costPerTu, 4);
  return out;
}

export async function createCostRate(db: Db, visible: Visible, values: Record<string, unknown>, fx: CatalogEffects = {}) {
  assertCanCreateShared(visible);
  const resolved = await resolveCostRateFields(db, RESOURCES["cost-rates"].schema.parse(values));
  const id = newCostRateId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.categoryCostRates).values({
        ...resolved,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create cost rate"),
  );
  await fx.audit?.({ entity: "category_cost_rates", entityPublicId: id, operation: "create", changes: resolved });
  return readVisibleRow<typeof s.categoryCostRates.$inferSelect>(db, s.categoryCostRates, visible, id);
}

export async function updateCostRate(db: Db, visible: Visible, id: string, patch: Record<string, unknown>, fx: CatalogEffects = {}) {
  const resolved = await resolveCostRateFields(db, parsePatch(RESOURCES["cost-rates"].schema, patch));
  return guardedUpdate<typeof s.categoryCostRates.$inferSelect>(
    db,
    s.categoryCostRates,
    "category_cost_rates",
    visible,
    id,
    resolved,
    fx,
  );
}

export async function deleteCostRate(db: Db, visible: Visible, id: string, fx: CatalogEffects = {}): Promise<number> {
  await updateCostRate(db, visible, id, { active: false }, fx);
  return 1;
}

// ---- discounts ----

const newDiscountId = makePublicId("dsc");

async function uniqueDiscountKey(db: Db, base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    const [hit] = await db.select({ id: s.discounts.id }).from(s.discounts).where(eq(s.discounts.key, candidate)).limit(1);
    if (!hit) return candidate;
  }
}

async function resolveDiscountTarget(db: Db, kind: string | undefined, targetPublicId: string): Promise<string> {
  switch (kind) {
    case "duration": {
      const [r] = await db.select({ id: s.durationPackages.id }).from(s.durationPackages).where(eq(s.durationPackages.id, targetPublicId)).limit(1);
      if (!r) throw new ValidationError("Target does not match a duration package");
      return r.id;
    }
    case "meal_size": {
      const [r] = await db.select({ id: s.mealSizes.id }).from(s.mealSizes).where(eq(s.mealSizes.id, targetPublicId)).limit(1);
      if (!r) throw new ValidationError("Target does not match a meal size");
      return r.id;
    }
    case "waiver_strategy": {
      const [r] = await db.select({ id: s.deliveryStrategies.id }).from(s.deliveryStrategies).where(eq(s.deliveryStrategies.id, targetPublicId)).limit(1);
      if (!r) throw new ValidationError("Target does not match a delivery strategy");
      return r.id;
    }
    default: {
      const [r] = await db.select({ id: s.deliveryFrequencies.id }).from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, targetPublicId)).limit(1);
      if (!r) throw new ValidationError("Target does not match a delivery frequency");
      return r.id;
    }
  }
}

async function assertTargetInCategoryD1(db: Db, kind: "delivery" | "meal_size", targetId: string, foodCategory: string) {
  const [hit] =
    kind === "delivery"
      ? await db.select({ category: s.deliveryFrequencies.foodCategory }).from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, targetId)).limit(1)
      : await db
          .select({ category: s.plans.foodCategory })
          .from(s.mealSizes)
          .innerJoin(s.plans, eq(s.plans.id, s.mealSizes.planId))
          .where(eq(s.mealSizes.id, targetId))
          .limit(1);
  if (hit && hit.category !== foodCategory) {
    throw new ValidationError(kind === "delivery" ? "That delivery option belongs to another food category" : "That meal size belongs to another food category");
  }
}

type StoredDiscount = { kind: string; foodCategory: string; targetId: string | null; minEatingDays: number | null; minTiffins: number | null };

async function discountToRow(db: Db, parsed: Record<string, unknown>, stored: StoredDiscount | null, timezone: string) {
  const out: Record<string, unknown> = { ...parsed };
  const kind = (parsed.kind as string | undefined) ?? stored?.kind;
  const foodCategory = (parsed.foodCategory as string | undefined) ?? stored?.foodCategory;
  const minEatingDays = parsed.minEatingDays !== undefined ? (parsed.minEatingDays as number | null) : stored?.minEatingDays;
  const minTiffins = parsed.minTiffins !== undefined ? (parsed.minTiffins as number | null) : stored?.minTiffins;
  if (parsed.targetId !== undefined) {
    out.targetId = parsed.targetId === null ? null : await resolveDiscountTarget(db, kind, String(parsed.targetId));
  }
  const targetId = (out.targetId !== undefined ? out.targetId : stored?.targetId) as string | null | undefined;
  if (parsed.amount != null && kind !== undefined && kind !== "meal_size") throw new ValidationError("A flat $ amount is only for meal-size discounts");
  if (parsed.amount != null && Number(parsed.percent ?? 0) > 0) throw new ValidationError("Use a percent or a flat $ amount, not both");
  if (minEatingDays != null && minTiffins != null) throw new ValidationError("Use a minimum of eating days or of plan size, not both");
  if (minEatingDays != null && kind !== undefined && kind !== "delivery") throw new ValidationError("Only delivery discounts use minimum eating days");
  if (minTiffins != null && kind !== undefined && kind !== "delivery" && kind !== "duration") throw new ValidationError("Only delivery and plan-length discounts use a minimum plan size");
  if (foodCategory !== undefined) {
    const category = await assertFoodCategory(db, foodCategory);
    if (minEatingDays != null && templateOf(category).ordering === "quantity") throw new ValidationError("Meal plans have no eating days");
    if (minTiffins != null && templateOf(category).ordering === "days") throw new ValidationError("Plan-size minimums are for meal categories");
    if (targetId != null && (kind === "delivery" || kind === "meal_size")) await assertTargetInCategoryD1(db, kind, targetId, foodCategory);
  }
  if (kind?.startsWith("waiver_")) {
    if (parsed.minWeeks != null) throw new ValidationError("Waivers don't use a minimum plan length");
    if (kind === "waiver_strategy" && parsed.targetId === null) throw new ValidationError("Pick the strategy whose fee is waived");
    if (kind !== "waiver_strategy" && parsed.targetId) throw new ValidationError("This waiver doesn't take a target");
    if (parsed.percent !== undefined && Number(parsed.percent) <= 0) throw new ValidationError("Waive more than 0%");
  }
  if (parsed.startsAt !== undefined) out.startsAt = parsed.startsAt ? cutoffMsFor(parsed.startsAt as string, 0, timezone) : null;
  if (parsed.endsAt !== undefined) out.endsAt = parsed.endsAt ? cutoffMsFor(parsed.endsAt as string, 23, timezone) + 3_599_999 : null;
  if (typeof out.startsAt === "number" && typeof out.endsAt === "number" && out.endsAt < out.startsAt) {
    throw new ValidationError("End date cannot be before start date");
  }
  return out;
}

export async function createDiscount(
  db: Db,
  visible: Visible,
  values: Record<string, unknown>,
  timezone: string,
  fx: CatalogEffects = {},
) {
  assertCanCreateShared(visible);
  const parsed = RESOURCES.discounts.schema.parse(values) as Record<string, unknown>;
  parsed.key = await uniqueDiscountKey(db, (parsed.key as string | undefined) || slug(String(parsed.name)) || "discount");
  const row = await discountToRow(db, parsed, null, timezone);
  const id = newDiscountId();
  const now = fx.now ?? Date.now();
  await commit(
    db,
    [
      db.insert(s.discounts).values({
        ...row,
        id,
        createdAt: now,
        updatedAt: now,
        createdBy: fx.actorId ?? null,
        updatedBy: fx.actorId ?? null,
      } as never),
    ],
    () => new ValidationError("Could not create discount"),
  );
  await fx.evictDerived?.();
  await fx.audit?.({ entity: "discounts", entityPublicId: id, operation: "create", changes: row });
  return readVisibleRow<typeof s.discounts.$inferSelect>(db, s.discounts, visible, id);
}

export async function updateDiscount(
  db: Db,
  visible: Visible,
  id: string,
  patch: Record<string, unknown>,
  timezone: string,
  fx: CatalogEffects = {},
) {
  const existing = await readVisibleRow<typeof s.discounts.$inferSelect>(db, s.discounts, visible, id);
  const parsed = parsePatch(RESOURCES.discounts.schema, patch);
  delete parsed.key;
  const row = await discountToRow(db, parsed, existing, timezone);
  const updated = await guardedUpdate<typeof s.discounts.$inferSelect>(db, s.discounts, "discounts", visible, id, row, fx);
  await fx.evictDerived?.();
  return updated;
}

export async function deleteDiscount(db: Db, visible: Visible, id: string, timezone: string, fx: CatalogEffects = {}): Promise<number> {
  await updateDiscount(db, visible, id, { active: false }, timezone, fx);
  return 1;
}

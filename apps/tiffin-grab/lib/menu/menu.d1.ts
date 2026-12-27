import { ValidationError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { makePublicId } from "@foundry/database";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import { rulesFor } from "@/lib/catalog/food-category-ref.d1";
import { TEMPLATES } from "@/lib/catalog/templates";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { formatDateOnly } from "@/lib/format/datetime";
import type { MealNutrition } from "@/lib/landing/health-dishes.pure";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { RUNNING } from "@/lib/orders/status";
import { ConflictError } from "@/lib/errors";
import { cutoffAtFor, cutoffSettingsFor } from "@/lib/settings/cutoff-hour";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { chunks, commit, guard, type AuditHook, type Stmt } from "./batch.d1";
import { enabledCategories, forPlan } from "./dish-categories.d1";
import type { MealTypesSettings } from "./meal-types";
import { nutritionOf, type PosterItem } from "./poster";
import { weekStartFor } from "./week";

/**
 * What the PG service did around a write that D1 code keeps outside: the audit trail, the cache evictions and the one cross-order cleanup
 * that cannot ride the menu batch.
 */
export type MenuEffects = {
  actorId?: string | null;
  audit?: AuditHook;
  /** The public poster cache and the public site's revalidation. */
  evictPublished?: () => Promise<void>;
  /** The exact released-week lookup cache. */
  evictReleased?: () => Promise<void>;
  /**
   * After an amend commits: drop the removed dishes' meal picks from open deliveries. One commit per order under its lease (calendar/picks
   * clearRemovedDishes), so it runs after the menu batch and is safe to repeat; `failed` orders are reported on the save result.
   */
  clearRemovedDishes?: (menuWeekId: string, dishIds: string[]) => Promise<{ orders: number; failed: string[] }>;
  now?: () => number;
};

export type ReleasedWeekRef = { id: string; publicId: string; weekStart: string };
export type DraftMenuItem = { id: string | null; dayOfWeek: DayOfWeek; slot: string; dishId: string; isDefault: boolean };
export type SavedMenuItem = DraftMenuItem & { id: string; position: number };

const newWeekId = makePublicId("mnw");
const newItemId = makePublicId("mni");
const ONCE = "A dish can be listed once in this menu";
const startDayName = (day: DayOfWeek) => (day === "sun" ? "Sunday" : "Monday");
const wrongDay = (day: DayOfWeek) => `This menu lists its dishes on ${startDayName(day)}`;

/** One message per locked state, so the admin knows what to do. */
function lockError(status: string): ValidationError {
  return status === "ready"
    ? new ValidationError("This menu is marked ready — move it back to draft to edit")
    : new ValidationError("This menu is released — edits are locked");
}

const WEEK_IS = (status: string) => `EXISTS (SELECT 1 FROM menu_weeks WHERE id = ? AND status = '${status}')`;

class GuardLost extends Error {}
const lost = () => new GuardLost();

async function weekOf(db: Db, id: string) {
  const [week] = await db.select({ id: s.menuWeeks.id, status: s.menuWeeks.status, foodCategory: s.menuWeeks.foodCategory, weekStart: s.menuWeeks.weekStart, updatedAt: s.menuWeeks.updatedAt })
    .from(s.menuWeeks).where(eq(s.menuWeeks.id, id)).limit(1);
  return week;
}

/** Content edits are draft-only, enforced server-side: a stale tab could rewrite a live menu under existing selections. */
async function draftWeek(db: Db, id: string) {
  const week = await weekOf(db, id);
  if (!week) throw new ValidationError("Week not found");
  if (week.status !== "draft") throw lockError(week.status);
  return week;
}

/** The food category's template; unknown reads as Indian and the two built-ins exist before their rows do, as on Postgres. */
async function templateFor(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
  return row?.template ?? (key === "healthy" ? "healthy" : "tiffin");
}

async function assertFoodCategory(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
  if (row) return row.template;
  if (key === "tiffin" || key === "healthy") return key;
  throw new ValidationError("Pick a food category");
}

/** The one day a meal menu lists its dishes on; null for a day menu. */
async function mealMenuDay(db: Db, foodCategory: string): Promise<DayOfWeek | null> {
  const template = await rulesFor(db, foodCategory);
  return template.ordering === "quantity" ? template.weekStartDay : null;
}

async function categoryIds(db: Db, keys: Iterable<string>): Promise<Map<string, string>> {
  const byKey = new Map((await db.select({ id: s.dishCategories.id, key: s.dishCategories.key }).from(s.dishCategories)).map((r) => [r.key, r.id]));
  for (const key of keys) if (!byKey.has(key)) throw new ValidationError(`Category "${key}" does not exist`);
  return byKey;
}

async function dishesByIds(db: Db, ids: string[]) {
  return (await Promise.all(chunks(ids).map((c) => db.select({ id: s.dishes.id, category: s.dishes.category, planId: s.dishes.planId }).from(s.dishes).where(inArray(s.dishes.id, c))))).flat();
}

const now = (fx: MenuEffects) => fx.now?.() ?? Date.now();

export async function upsertWeek(db: Db, input: { weekStart: string; foodCategory: string }, fx: MenuEffects = {}) {
  const template = await assertFoodCategory(db, input.foodCategory);
  if (weekStartFor(input.weekStart, template) !== input.weekStart) throw new ValidationError(`Weeks start on a ${startDayName(TEMPLATES[template].weekStartDay)}`);
  // orderCutoff is a NOT NULL column we keep populated with a representative value (the first delivery day's cutoff), derived TZ-correctly.
  const cutoffMs = cutoffAtFor(input.weekStart, cutoffSettingsFor(await getAppSettingsD1(db, now(fx)), input.foodCategory));
  const at = and(eq(s.menuWeeks.weekStart, input.weekStart), eq(s.menuWeeks.foodCategory, input.foodCategory));
  const [existing] = await db.select({ id: s.menuWeeks.id }).from(s.menuWeeks).where(at).limit(1);
  // Insert-or-keep then stamp: two tabs creating the same week both end up with the one row.
  await commit(db, [
    db.insert(s.menuWeeks).values({ id: newWeekId(), weekStart: input.weekStart, foodCategory: input.foodCategory, orderCutoff: cutoffMs, createdBy: fx.actorId ?? null, updatedBy: fx.actorId ?? null } as never).onConflictDoNothing(),
    db.update(s.menuWeeks).set({ orderCutoff: cutoffMs, updatedBy: fx.actorId ?? null, updatedAt: now(fx) } as never).where(at),
  ], lost);
  const [row] = await db.select().from(s.menuWeeks).where(at).limit(1);
  await fx.audit?.({ entity: "menu_weeks", entityPublicId: row!.id, operation: existing ? "update" : "create", changes: { orderCutoff: cutoffMs } });
  return row!;
}

export async function addItem(db: Db, input: { menuWeekId: string; dayOfWeek: DayOfWeek; slot: string; dishId: string; position: number }, fx: MenuEffects = {}) {
  const week = await weekOf(db, input.menuWeekId);
  if (!week) throw new ValidationError("Week not found");
  if (week.status !== "draft") throw new ValidationError("This menu is released — edits are locked");
  if (!(await enabledCategories(db)).some((c) => c.key === input.slot)) throw new ValidationError(`Category "${input.slot}" is not enabled`);
  const categoryId = (await categoryIds(db, [input.slot])).get(input.slot)!;
  const [dish] = await db.select({ id: s.dishes.id, category: s.dishes.category }).from(s.dishes).where(eq(s.dishes.id, input.dishId)).limit(1);
  if (!dish) throw new ValidationError("Dish not found");
  // A categorized dish may only go in its own category's slot; a null-category dish may go in any.
  if (dish.category != null && dish.category !== input.slot) throw new ValidationError("Dish category does not match slot");
  const mealDay = await mealMenuDay(db, week.foodCategory);
  if (mealDay) {
    if (input.dayOfWeek !== mealDay) throw new ValidationError(wrongDay(mealDay));
    const listed = await db.select({ categoryId: s.menuItems.categoryId }).from(s.menuItems).where(and(eq(s.menuItems.menuWeekId, week.id), eq(s.menuItems.dishId, dish.id)));
    if (listed.some((i) => i.categoryId !== categoryId)) throw new ValidationError(ONCE);
  }
  const cell = and(eq(s.menuItems.menuWeekId, week.id), eq(s.menuItems.dayOfWeek, input.dayOfWeek), eq(s.menuItems.categoryId, categoryId), eq(s.menuItems.dishId, dish.id));
  const [dupe] = await db.select({ id: s.menuItems.id }).from(s.menuItems).where(cell).limit(1);
  if (dupe) return null;
  const id = newItemId();
  // The unique index on the cell turns a second tab's identical add into a no-op; the guard keeps a release that slipped in from taking it.
  await commit(db, [
    guard(WEEK_IS("draft"), [week.id]),
    db.insert(s.menuItems).values({ id, menuWeekId: week.id, dayOfWeek: input.dayOfWeek, categoryId, dishId: dish.id, isDefault: false, position: input.position, createdBy: fx.actorId ?? null } as never).onConflictDoNothing(),
  ], () => new ValidationError("This menu is released — edits are locked"));
  const [row] = await db.select().from(s.menuItems).where(cell).limit(1);
  if (row?.id === id) await fx.audit?.({ entity: "menu_items", entityPublicId: id, operation: "create", changes: { menuWeekId: week.id, dayOfWeek: input.dayOfWeek, categoryId, dishId: dish.id, position: input.position } });
  return row ?? null;
}

export async function removeItem(db: Db, id: string, fx: MenuEffects = {}): Promise<void> {
  const [item] = await db.select({ menuWeekId: s.menuItems.menuWeekId }).from(s.menuItems).where(eq(s.menuItems.id, id)).limit(1);
  if (!item) throw new ValidationError("Menu item not found");
  await draftWeek(db, item.menuWeekId);
  await commit(db, [guard(WEEK_IS("draft"), [item.menuWeekId]), db.delete(s.menuItems).where(eq(s.menuItems.id, id))], () => new ValidationError("This menu is released — edits are locked"));
  await fx.audit?.({ entity: "menu_items", entityPublicId: id, operation: "delete", changes: {} });
}

export async function reorderItems(db: Db, input: { menuWeekId: string; dayOfWeek: DayOfWeek; slot: string; orderedItemIds: string[] }): Promise<void> {
  const week = await draftWeek(db, input.menuWeekId);
  // Bulk position update by id; deliberately not audited.
  await commit(db, [
    guard(WEEK_IS("draft"), [week.id]),
    ...input.orderedItemIds.map((id, idx) => db.update(s.menuItems).set({ position: idx }).where(eq(s.menuItems.id, id))),
  ], () => lockError("released"));
}

export async function setDefault(db: Db, input: { itemId: string }): Promise<void> {
  const [item] = await db
    .select({ id: s.menuItems.id, menuWeekId: s.menuItems.menuWeekId, dayOfWeek: s.menuItems.dayOfWeek, categoryId: s.menuItems.categoryId, isDefault: s.menuItems.isDefault, weekStatus: s.menuWeeks.status, planId: s.dishes.planId })
    .from(s.menuItems)
    .innerJoin(s.menuWeeks, eq(s.menuItems.menuWeekId, s.menuWeeks.id))
    .innerJoin(s.dishes, eq(s.dishes.id, s.menuItems.dishId))
    .where(eq(s.menuItems.id, input.itemId)).limit(1);
  if (!item) throw new ValidationError("Menu item not found");
  if (item.weekStatus !== "draft") throw new ValidationError("Defaults can only be set on a draft week");
  // One default per (week, day, slot, plan), same rule as saveWeek; toggle off if it was already default. Raw bulk update, NOT audited.
  await commit(db, [
    guard(WEEK_IS("draft"), [item.menuWeekId]),
    db.update(s.menuItems).set({ isDefault: false }).where(and(
      eq(s.menuItems.menuWeekId, item.menuWeekId), eq(s.menuItems.dayOfWeek, item.dayOfWeek), eq(s.menuItems.categoryId, item.categoryId!),
      inArray(s.menuItems.dishId, db.select({ id: s.dishes.id }).from(s.dishes).where(eq(s.dishes.planId, item.planId))),
    )),
    ...(item.isDefault ? [] : [db.update(s.menuItems).set({ isDefault: true }).where(eq(s.menuItems.id, item.id))]),
  ], () => new ValidationError("Defaults can only be set on a draft week"));
}

/**
 * Persist a whole week's working copy in one atomic batch, diffing against what is stored.
 *
 * Concurrency: the batch opens with a guard on the week's updatedAt (and status), so a second tab that loaded earlier is rejected, with
 * nothing written, rather than silently overwriting. The dishes' picks on open meal deliveries are cleared after the batch (see MenuEffects).
 */
export async function saveWeek(
  db: Db,
  input: { menuWeekId: string; expectedUpdatedAt: number; items: DraftMenuItem[]; amend?: boolean },
  fx: MenuEffects = {},
): Promise<{ updatedAt: number; items: SavedMenuItem[]; resetPicks: number; clearedPicks?: { orders: number; failed: string[] } }> {
  const week = await weekOf(db, input.menuWeekId);
  if (!week) throw new ValidationError("Week not found");
  // A released week is editable only through an explicit amend, so nothing can rewrite a live menu by accident. `ready` is frozen either way.
  if (week.status === "ready") throw lockError("ready");
  if (week.status === "released" && !input.amend) throw lockError("released");

  const allowed = new Set((await enabledCategories(db)).map((c) => c.key));
  const categoryIdByKey = await categoryIds(db, input.items.map((i) => i.slot));
  const dishRows = await dishesByIds(db, [...new Set(input.items.map((i) => i.dishId))]);
  const dishById = new Map(dishRows.map((d) => [d.id, d]));

  // Same rules addItem enforces per click, applied to the whole list up front so a save is all-or-nothing.
  const seenCell = new Set<string>();
  const seenDefault = new Set<string>();
  const mealDay = await mealMenuDay(db, week.foodCategory);
  const seenDish = new Set<string>();
  for (const item of input.items) {
    if (mealDay) {
      if (item.dayOfWeek !== mealDay) throw new ValidationError(wrongDay(mealDay));
      if (seenDish.has(item.dishId)) throw new ValidationError(ONCE);
      seenDish.add(item.dishId);
    }
    if (!allowed.has(item.slot)) throw new ValidationError(`Category "${item.slot}" is not enabled`);
    const dish = dishById.get(item.dishId);
    if (!dish) throw new ValidationError("Dish not found");
    if (dish.category != null && dish.category !== item.slot) throw new ValidationError("Dish category does not match slot");
    const cellKey = `${item.dayOfWeek}:${item.slot}:${item.dishId}`;
    if (seenCell.has(cellKey)) throw new ValidationError("The same dish is listed twice in one day and category");
    seenCell.add(cellKey);
    // One default per (day, category, plan): the builder slots by (category, plan), so Veg and Non-Veg each keep theirs.
    if (item.isDefault) {
      const groupKey = `${item.dayOfWeek}:${item.slot}:${dish.planId}`;
      if (seenDefault.has(groupKey)) throw new ValidationError("Only one dish can be the default for a day, category and plan");
      seenDefault.add(groupKey);
    }
  }

  const stored = await db.select({ id: s.menuItems.id, dishId: s.menuItems.dishId }).from(s.menuItems).where(eq(s.menuItems.menuWeekId, week.id));
  const storedIds = new Set(stored.map((r) => r.id));
  for (const item of input.items) {
    if (item.id && !storedIds.has(item.id)) throw new ConflictError("A menu item no longer exists — reload the week before saving");
  }
  const keptIds = new Set(input.items.flatMap((i) => (i.id ? [i.id] : [])));
  const removedIds = stored.map((r) => r.id).filter((id) => !keptIds.has(id));

  // Position is the row's index within its own (day, slot) group, in the order the client sent it. Derived here, never trusted from the client.
  const nextPosition = new Map<string, number>();
  const positioned = input.items.map((item) => {
    const groupKey = `${item.dayOfWeek}:${item.slot}`;
    const position = nextPosition.get(groupKey) ?? 0;
    nextPosition.set(groupKey, position + 1);
    return { ...item, position };
  });

  // Picks this save orphans. Deleting them makes the fallback to the day's default explicit and auditable.
  const impact = input.amend ? await amendImpact(db, { menuWeekId: input.menuWeekId, items: input.items }, fx) : null;
  const removedDishIds = [...new Set(stored.map((r) => r.dishId).filter((id) => !dishById.has(id)))];

  // The stamp must move even inside the same millisecond, or a second save of the same token would pass the guard.
  const stamp = Math.max(now(fx), input.expectedUpdatedAt + 1);
  const stmts: Stmt[] = [
    guard(`EXISTS (SELECT 1 FROM menu_weeks WHERE id = ? AND updated_at = ? AND status IN (${input.amend ? "'draft', 'released'" : "'draft'"}))`, [week.id, input.expectedUpdatedAt]),
    db.update(s.menuWeeks).set({ updatedAt: stamp, updatedBy: fx.actorId ?? null } as never).where(eq(s.menuWeeks.id, week.id)),
    ...chunks(impact?.brokenIds ?? []).map((c) => db.delete(s.mealSelections).where(inArray(s.mealSelections.id, c))),
    ...chunks(removedIds).map((c) => db.delete(s.menuItems).where(inArray(s.menuItems.id, c))),
    // One statement per row: a multi-row insert binds every column of every row, and D1 allows 100 params a statement.
    ...positioned.filter((i) => !i.id).map((i) => db.insert(s.menuItems).values({
      menuWeekId: week.id, dayOfWeek: i.dayOfWeek, categoryId: categoryIdByKey.get(i.slot)!, dishId: i.dishId, isDefault: i.isDefault, position: i.position, createdBy: fx.actorId ?? null,
    } as never)),
    // Raw bulk update, NOT audited, as on Postgres.
    ...positioned.filter((i) => i.id).map((i) => db.update(s.menuItems).set({
      dayOfWeek: i.dayOfWeek, categoryId: categoryIdByKey.get(i.slot)!, dishId: i.dishId, isDefault: i.isDefault, position: i.position, updatedAt: stamp,
    } as never).where(eq(s.menuItems.id, i.id!))),
  ];
  await commit(db, stmts, () => new ConflictError("This menu changed in another tab — reload before saving"));

  let clearedPicks: { orders: number; failed: string[] } | undefined;
  if (mealDay && input.amend && removedDishIds.length) clearedPicks = await fx.clearRemovedDishes?.(week.id, removedDishIds);
  // An amend changed a live menu, so the public poster's cached copy is now wrong.
  if (input.amend) await fx.evictPublished?.();

  const [saved, fresh] = await Promise.all([weekWithItems(db, input.menuWeekId), weekOf(db, week.id)]);
  return {
    updatedAt: fresh!.updatedAt,
    resetPicks: impact?.resetPicks ?? 0,
    ...(clearedPicks ? { clearedPicks } : {}),
    items: saved.items.map((i) => ({ id: i.publicId, dayOfWeek: i.dayOfWeek as DayOfWeek, slot: i.slot, dishId: i.dishId, isDefault: i.isDefault, position: i.position })),
  };
}

/** Duplicate a week's dishes into another week: the single biggest weekly-ops saving. The target must be a draft. */
export async function copyWeek(db: Db, input: { fromWeekId: string; toWeekId: string }): Promise<{ copied: number }> {
  const from = await weekOf(db, input.fromWeekId);
  if (!from) throw new ValidationError("Source week not found");
  const to = await weekOf(db, input.toWeekId);
  if (to && to.foodCategory !== from.foodCategory) throw new ValidationError("A menu can only be copied within the same category");
  const target = await draftWeek(db, input.toWeekId);
  const source = await db.select().from(s.menuItems).where(eq(s.menuItems.menuWeekId, from.id)).orderBy(asc(s.menuItems.position));
  if (source.length === 0) throw new ValidationError("That week has no dishes to copy");
  await commit(db, [
    guard(WEEK_IS("draft"), [target.id]),
    db.delete(s.menuItems).where(eq(s.menuItems.menuWeekId, target.id)),
    ...source.map((i) => db.insert(s.menuItems).values({ menuWeekId: target.id, dayOfWeek: i.dayOfWeek, categoryId: i.categoryId, dishId: i.dishId, isDefault: i.isDefault, position: i.position } as never)),
  ], () => lockError("released"));
  return { copied: source.length };
}

type Problem = { kind: "missing" | "extra"; day: DayOfWeek; planName: string; planPublicId: string; categoryKey: string; categoryLabel: string; dishNames: string[] };

/**
 * Which (plan, day, category) cells would leave a subscriber without a dish. Warnings only: release() ignores them. Only days that already
 * have dishes are checked.
 */
export async function releaseProblems(db: Db, weekId: string): Promise<Problem[]> {
  const week = await weekOf(db, weekId);
  if (!week) throw new ValidationError("Week not found");
  const items = await db
    .select({ dayOfWeek: s.menuItems.dayOfWeek, slot: s.dishCategories.key, dishId: s.menuItems.dishId, dishName: s.dishes.name })
    .from(s.menuItems)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .innerJoin(s.dishes, eq(s.dishes.id, s.menuItems.dishId))
    .where(eq(s.menuItems.menuWeekId, week.id))
    .orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt));
  // A meal week has one day, so an empty one is a gap; on a day week, skipping a day is a choice.
  const mealDay = await mealMenuDay(db, week.foodCategory);
  if (!mealDay && items.length === 0) return [];
  const daysWithItems = mealDay ? [mealDay] : ([...new Set(items.map((i) => i.dayOfWeek))] as DayOfWeek[]);

  // Every active plan of the week's category: a hole for any of them is a hole.
  const planRows = await db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans).where(and(eq(s.plans.active, true), eq(s.plans.foodCategory, week.foodCategory)));
  const problems: Problem[] = [];
  for (const plan of planRows) {
    const [categories, requiredRows, membership] = await Promise.all([
      forPlan(db, plan.id),
      // Keyed by the ITEM's own planId, not its parent meal size's. A category nobody orders is not required, so it cannot block a release.
      db.select({ category: s.mealSizeItems.category }).from(s.mealSizeItems).innerJoin(s.mealSizes, eq(s.mealSizeItems.mealSizeId, s.mealSizes.id))
        .where(and(eq(s.mealSizeItems.planId, plan.id), eq(s.mealSizes.active, true))),
      db.select({ dishId: s.dishes.id }).from(s.dishes).where(eq(s.dishes.planId, plan.id)),
    ]);
    const required = new Set(requiredRows.map((r) => r.category));
    const planDishIds = new Set(membership.map((m) => m.dishId));
    for (const day of daysWithItems) {
      for (const category of categories) {
        if (!required.has(category.key)) continue;
        // Plan membership first: several dishes in one fixed category can be correct, one per plan. Only dishes reaching the SAME plan compete.
        const served = items.filter((i) => i.dayOfWeek === day && i.slot === category.key && planDishIds.has(i.dishId));
        const base = { day, planName: plan.name, planPublicId: plan.id, categoryKey: category.key, categoryLabel: category.label };
        if (served.length === 0) problems.push({ kind: "missing", ...base, dishNames: [] });
        // A fixed category serves exactly one dish per subscriber, so anything past the first never reaches this plan's plate.
        else if (!category.selectable && served.length > 1) problems.push({ kind: "extra", ...base, dishNames: served.map((i) => i.dishName) });
      }
    }
  }
  return problems;
}

export type RemovedDishImpact = { rows: number; meals: number; affectedOrders: number; deliveryDates: string[]; pastCutoff: number };

/** What dropping these dishes from a released meal week would take away from open meal deliveries. Reads only. */
export async function removedDishImpact(db: Db, menuWeekId: string, dishIds: string[], at = Date.now()): Promise<RemovedDishImpact> {
  const [week] = await db.select({ weekStart: s.menuWeeks.weekStart, foodCategory: s.menuWeeks.foodCategory }).from(s.menuWeeks).where(eq(s.menuWeeks.id, menuWeekId)).limit(1);
  const today = appTodayIso((await getAppSettingsD1(db, at)).timezone, at);
  const found = !week ? [] : (await Promise.all(chunks(dishIds).map((c) =>
    db.select({ deliveryId: s.deliveries.id, orderId: s.deliveries.orderId, deliveryDate: s.deliveries.deliveryDate, cutoffAt: s.deliveries.cutoffAt, quantity: s.deliveryDishPicks.quantity, autoQuantity: s.deliveryDishPicks.autoQuantity })
      .from(s.deliveryDishPicks)
      .innerJoin(s.deliveries, eq(s.deliveries.id, s.deliveryDishPicks.deliveryId))
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .where(and(
        inArray(s.deliveryDishPicks.dishId, c),
        // A meal delivery that can still change: scheduled, not delivered, today or later, inside this week.
        eq(s.orders.ordering, "quantity"), eq(s.deliveries.status, "scheduled"),
        or(isNull(s.deliveries.optimoCompletionStatus), ne(s.deliveries.optimoCompletionStatus, "success")),
        gte(s.deliveries.deliveryDate, today), eq(s.plans.foodCategory, week.foodCategory),
        gte(s.deliveries.deliveryDate, week.weekStart), lte(s.deliveries.deliveryDate, addDaysIso(week.weekStart, 6)),
      )),
  ))).flat().filter((r) => r.quantity + r.autoQuantity > 0); // A row kept at 0 takes no meal away.
  return {
    rows: found.length,
    meals: found.reduce((n, r) => n + r.quantity + r.autoQuantity, 0),
    affectedOrders: new Set(found.map((r) => r.orderId)).size,
    deliveryDates: [...new Set(found.map((r) => r.deliveryDate))].sort(),
    pastCutoff: new Set(found.filter((r) => isCutoffPassed(r.cutoffAt, at)).map((r) => r.deliveryId)).size,
  };
}

/**
 * Customer picks this save would invalidate. A pick survives only while the dish it points at is still on the menu for that exact day and
 * category; otherwise the day's default would replace it, unannounced.
 */
export async function amendImpact(db: Db, input: { menuWeekId: string; items: DraftMenuItem[] }, fx: Pick<MenuEffects, "now"> = {}) {
  const week = await weekOf(db, input.menuWeekId);
  if (!week) throw new ValidationError("Week not found");

  // A meal menu has no day picks: what a removed dish costs is counted in meals.
  if (await mealMenuDay(db, week.foodCategory)) {
    const stored = await db.select({ dishId: s.menuItems.dishId }).from(s.menuItems).where(eq(s.menuItems.menuWeekId, week.id));
    const kept = new Set((await dishesByIds(db, input.items.map((i) => i.dishId))).map((d) => d.id));
    const { rows, ...impact } = await removedDishImpact(db, week.id, [...new Set(stored.map((r) => r.dishId).filter((id) => !kept.has(id)))], now(fx));
    return { resetPicks: rows, days: [] as DayOfWeek[], brokenIds: [] as string[], ...impact };
  }

  const picks = await db
    .select({ id: s.mealSelections.id, dayOfWeek: s.mealSelections.dayOfWeek, slot: s.dishCategories.key, orderId: s.mealSelections.orderId, dishId: s.dishes.id, dishCategory: s.dishes.category })
    .from(s.mealSelections)
    .innerJoin(s.dishes, eq(s.mealSelections.dishId, s.dishes.id))
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.mealSelections.categoryId))
    .where(eq(s.mealSelections.menuWeekId, week.id));
  const surviving = new Set(input.items.map((i) => `${i.dayOfWeek}:${i.slot}:${i.dishId}`));
  const onDay = new Set(input.items.map((i) => `${i.dayOfWeek}:${i.dishId}`));
  // A side pick (5 Item's 8oz sabzi taking the day's dal) is stored under its own slot with a dish from another category; it survives while that dish is still on the day.
  const side = (p: (typeof picks)[number]) => p.dishCategory != null && p.dishCategory !== p.slot;
  const broken = picks.filter((p) => !surviving.has(`${p.dayOfWeek}:${p.slot}:${p.dishId}`) && !(side(p) && onDay.has(`${p.dayOfWeek}:${p.dishId}`)));
  return {
    resetPicks: broken.length,
    affectedOrders: new Set(broken.map((p) => p.orderId)).size,
    days: [...new Set(broken.map((p) => p.dayOfWeek))] as DayOfWeek[],
    brokenIds: broken.map((p) => p.id),
    meals: 0,
    deliveryDates: [] as string[],
    pastCutoff: 0,
  };
}

/** One guarded status step. The guard sits inside the write, so two staff moving the same week cannot both win. */
async function moveWeek(db: Db, id: string, from: string, to: string, message: string, extra: Record<string, unknown>, fx: MenuEffects): Promise<void> {
  try {
    await commit(db, [
      guard(WEEK_IS(from), [id]),
      db.update(s.menuWeeks).set({ status: to, updatedBy: fx.actorId ?? null, ...extra } as never).where(eq(s.menuWeeks.id, id)),
    ], lost);
  } catch (e) {
    if (e instanceof GuardLost) throw new ValidationError(message);
    throw e;
  }
  await fx.audit?.({ entity: "menu_weeks", entityPublicId: id, operation: "update", changes: { status: to, ...extra } });
}

async function weekFor(db: Db, id: string) {
  const week = await weekOf(db, id);
  if (!week) throw new ValidationError("Week not found");
  return week;
}

export async function markReady(db: Db, weekId: string, fx: MenuEffects = {}): Promise<void> {
  const week = await weekFor(db, weekId);
  if (week.status !== "draft") throw new ValidationError("Only a draft can be marked ready");
  await moveWeek(db, week.id, "draft", "ready", "Only a draft can be marked ready", {}, fx);
  await fx.evictReleased?.();
}

export async function backToDraft(db: Db, weekId: string, fx: MenuEffects = {}): Promise<void> {
  const week = await weekFor(db, weekId);
  if (week.status !== "ready") throw new ValidationError("Only a week marked ready can go back to draft");
  await moveWeek(db, week.id, "ready", "draft", "Only a week marked ready can go back to draft", {}, fx);
  await fx.evictReleased?.();
}

/** Customers with a running plan in one category: the people who have meals to pick. Read once, with what a notice needs, so a bulk send does no per-customer read. */
async function activeCustomers(db: Db, foodCategory: string) {
  return db.selectDistinct({ id: s.users.id, email: s.users.email, phone: s.users.phone, notifyEmail: s.users.notifyEmail, locale: s.users.locale }).from(s.users)
    .innerJoin(s.orders, eq(s.orders.userId, s.users.id))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(inArray(s.orders.status, [...RUNNING]), eq(s.users.status, "active"), eq(s.plans.foodCategory, foodCategory)));
}

const ANNOUNCE_CHUNK = 50;

/**
 * Marketing mail for a released week: the engine drops it for anyone unsubscribed or suppressed. One outbox row per active customer, in
 * batches of 50. Safe to repeat: a dedupe key per (week, customer) plus the unique idempotency key make a second run a no-op, so a caller
 * whose release call failed after the week went live just runs this again.
 */
export async function announceRelease(db: Db, weekId: string, fx: Pick<MenuEffects, "now"> = {}): Promise<{ customers: number }> {
  const week = await weekFor(db, weekId);
  if (week.status !== "released") throw new ValidationError("Only a released menu can be announced");
  const at = now(fx);
  const weekLabel = formatDateOnly(week.weekStart, { mode: "long" });
  const customers = await activeCustomers(db, week.foodCategory);
  const stmts: Stmt[] = [];
  for (const c of customers) {
    stmts.push(...(await noticeStatementsD1(db, {
      event: "menu_released", kind: "marketing", recipientId: c.id,
      title: "This week's menu is out",
      body: `The menu for the week of ${weekLabel} is live. Pick your meals before the cutoff.`,
      href: "/me/deliveries", data: { menuWeek: { weekStartIso: weekLabel } },
      dedupeKey: `menu_released:${week.id}:${c.id}`,
    }, { now: at, user: c })));
  }
  for (const c of chunks(stmts, ANNOUNCE_CHUNK)) await commit(db, c, lost);
  return { customers: customers.length };
}

/**
 * Ready to released: one guarded step, then the announcement. The flip never waits on the mail (a big list cannot fit one batch), so if
 * the announcement throws the week is already live and the caller runs announceRelease again.
 */
export async function release(db: Db, weekId: string, fx: MenuEffects = {}): Promise<void> {
  const week = await weekFor(db, weekId);
  if (week.status === "released") throw new ValidationError("This menu is already released");
  // Release is the second step: staff mark the week ready (reviewed and frozen) first, so a half-built draft can never go live in one click.
  if (week.status !== "ready") throw new ValidationError("Mark the menu ready before releasing it");
  // Gaps (missing categories / surplus on a fixed slot) stay as builder warnings via releaseProblems; they do not block going live.
  await moveWeek(db, week.id, "ready", "released", "This menu is already released, or is no longer marked ready", { releasedAt: now(fx) }, fx);
  await fx.evictPublished?.();
  await announceRelease(db, week.id, fx);
}

export async function listWeeks(db: Db, foodCategory: string) {
  const rows = await db
    .select({ publicId: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart, status: s.menuWeeks.status, releasedAt: s.menuWeeks.releasedAt, itemCount: sql<number>`count(${s.menuItems.id})` })
    .from(s.menuWeeks).leftJoin(s.menuItems, eq(s.menuItems.menuWeekId, s.menuWeeks.id))
    .where(eq(s.menuWeeks.foodCategory, foodCategory))
    .groupBy(s.menuWeeks.id).orderBy(desc(s.menuWeeks.weekStart));
  return rows.map((r) => ({ ...r, itemCount: Number(r.itemCount) }));
}

export async function listWeekMenus(db: Db, foodCategory: string) {
  const weeks = await db.select({ id: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart, status: s.menuWeeks.status, releasedAt: s.menuWeeks.releasedAt })
    .from(s.menuWeeks).where(eq(s.menuWeeks.foodCategory, foodCategory)).orderBy(desc(s.menuWeeks.weekStart));
  const categories = await enabledCategories(db);
  if (weeks.length === 0) return [];
  // Joined on the category rather than an IN over every week id, which would pass the 100-param limit.
  const rows = await db
    .select({ menuWeekId: s.menuItems.menuWeekId, dayOfWeek: s.menuItems.dayOfWeek, slot: s.dishCategories.key, position: s.menuItems.position, dishName: s.dishes.name })
    .from(s.menuItems)
    .innerJoin(s.menuWeeks, eq(s.menuWeeks.id, s.menuItems.menuWeekId))
    .innerJoin(s.dishes, eq(s.menuItems.dishId, s.dishes.id))
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(eq(s.menuWeeks.foodCategory, foodCategory))
    .orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt));
  const byWeek = new Map<string, PosterItem[]>();
  for (const r of rows) {
    const list = byWeek.get(r.menuWeekId) ?? [];
    list.push({ dayOfWeek: r.dayOfWeek as DayOfWeek, slot: r.slot, dishName: r.dishName, position: r.position });
    byWeek.set(r.menuWeekId, list);
  }
  return weeks.map((w) => {
    const items = byWeek.get(w.id) ?? [];
    return { publicId: w.id, weekStart: w.weekStart, status: w.status, releasedAt: w.releasedAt, itemCount: items.length, slots: categories, items };
  });
}

export async function activeDishes(db: Db, foodCategory: string) {
  return db.select({ id: s.dishes.id, name: s.dishes.name, category: s.dishes.category, planId: s.plans.id })
    .from(s.dishes).innerJoin(s.plans, eq(s.plans.id, s.dishes.planId))
    .where(and(eq(s.dishes.active, true), eq(s.plans.foodCategory, foodCategory))).orderBy(asc(s.dishes.name));
}

export async function activePlans(db: Db, foodCategory: string) {
  return (await db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans).where(and(eq(s.plans.active, true), eq(s.plans.foodCategory, foodCategory)))).map((p) => ({ ...p, publicId: p.id }));
}

/** "N needed" hint + slot list source: every (category, plan) pair any active meal size's composition asks for. */
export async function activeSizeItems(db: Db, foodCategory: string) {
  return db.select({ mealSizeId: s.mealSizeItems.mealSizeId, category: s.mealSizeItems.category, planId: s.mealSizeItems.planId })
    .from(s.mealSizeItems)
    .innerJoin(s.mealSizes, eq(s.mealSizeItems.mealSizeId, s.mealSizes.id))
    .innerJoin(s.plans, eq(s.plans.id, s.mealSizeItems.planId))
    .where(and(eq(s.mealSizes.active, true), eq(s.plans.foodCategory, foodCategory)));
}

/** The PG service mapped internal ids to public ones; on D1 they are the same string. */
export async function dishPublicIds(db: Db): Promise<Map<string, string>> {
  return new Map((await db.select({ id: s.dishes.id }).from(s.dishes)).map((d) => [d.id, d.id]));
}

export async function weekWithItems(db: Db, weekId: string) {
  const [week] = await db.select().from(s.menuWeeks).where(eq(s.menuWeeks.id, weekId)).limit(1);
  if (!week) return { week: undefined, items: [] };
  // Category key aliased back to `slot`: callers work in keys, storage is a foreign key.
  const items = await db
    .select({ publicId: s.menuItems.id, menuWeekId: s.menuItems.menuWeekId, dayOfWeek: s.menuItems.dayOfWeek, slot: s.dishCategories.key, categoryId: s.menuItems.categoryId, dishId: s.menuItems.dishId, isDefault: s.menuItems.isDefault, position: s.menuItems.position })
    .from(s.menuItems).innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(eq(s.menuItems.menuWeekId, week.id)).orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt));
  return { week, items };
}

/** Exact released week for a food category + weekStart. The same gate Deliveries and the customer Menu use: never falls back to another week. */
export async function getReleasedWeek(db: Db, weekStart: string, foodCategory: string): Promise<ReleasedWeekRef | null> {
  const [week] = await db.select({ id: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart }).from(s.menuWeeks)
    .where(and(eq(s.menuWeeks.weekStart, weekStart), eq(s.menuWeeks.foodCategory, foodCategory), eq(s.menuWeeks.status, "released"))).limit(1);
  return week ? { id: week.id, publicId: week.id, weekStart: week.weekStart } : null;
}

/** Batch of released weeks for calendar ranges; preserves exact weekStart matching. */
export async function getReleasedWeeks(db: Db, weekStarts: string[], foodCategory: string): Promise<ReleasedWeekRef[]> {
  const rows = (await Promise.all(chunks(weekStarts).map((c) =>
    db.select({ id: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart }).from(s.menuWeeks)
      .where(and(inArray(s.menuWeeks.weekStart, c), eq(s.menuWeeks.foodCategory, foodCategory), eq(s.menuWeeks.status, "released"))),
  ))).flat();
  return rows.map((r) => ({ id: r.id, publicId: r.id, weekStart: r.weekStart }));
}

/**
 * How often customers chose each dish (by name) on menus from `sinceWeekStart` on. meal_selections rows exist only for explicit picks, never
 * defaults, so this is real preference. Feeds the customer menu's Popular badge. Uncached: the caller caches it (it moves slowly).
 */
export async function dishPickCounts(db: Db, sinceWeekStart: string, foodCategory: string): Promise<Record<string, number>> {
  const [rows, meals] = await Promise.all([
    db.select({ name: s.dishes.name, picks: sql<number>`count(*)` }).from(s.mealSelections)
      .innerJoin(s.dishes, eq(s.dishes.id, s.mealSelections.dishId))
      .innerJoin(s.menuWeeks, eq(s.menuWeeks.id, s.mealSelections.menuWeekId))
      .where(and(gte(s.menuWeeks.weekStart, sinceWeekStart), eq(s.menuWeeks.foodCategory, foodCategory)))
      .groupBy(s.dishes.name),
    // Meal plans: the meals the customer chose, never the automatic ones.
    db.select({ name: s.dishes.name, picks: sql<number>`sum(${s.deliveryDishPicks.quantity})` }).from(s.deliveryDishPicks)
      .innerJoin(s.dishes, eq(s.dishes.id, s.deliveryDishPicks.dishId))
      .innerJoin(s.deliveries, eq(s.deliveries.id, s.deliveryDishPicks.deliveryId))
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .where(and(gt(s.deliveryDishPicks.quantity, 0), eq(s.deliveries.status, "scheduled"), gte(s.deliveries.deliveryDate, sinceWeekStart), eq(s.plans.foodCategory, foodCategory)))
      .groupBy(s.dishes.name),
  ]);
  const out: Record<string, number> = {};
  for (const r of [...rows, ...meals]) out[r.name] = (out[r.name] ?? 0) + Number(r.picks);
  return out;
}

/** What the poster needs from outside the database: the per-template theme setting and the Health fact lines (both read PG-bound modules). */
export type PublishedEnv = {
  mealTypes: () => Promise<MealTypesSettings>;
  dishFactLines: (description: string | null, fields?: MealNutrition) => string[];
  now?: () => number;
};

export async function getPublishedWeek(db: Db, foodCategory: string, weekStart: string | undefined, organizationId: string | null | undefined, env: PublishedEnv) {
  if (organizationId) {
    const [org] = await db.select({ id: s.organization.id }).from(s.organization).where(eq(s.organization.id, organizationId)).limit(1);
    if (!org) return null;
  }
  let weekId: string;
  let resolvedWeekStart: string;
  // Explicit weekStart: the same exact-match path as getReleasedWeek (Menu and Deliveries agree). None: this week's released week (app TZ), else
  // null, with no fallback to another week (marketing/PDF "current poster" only, not the customer calendar).
  if (weekStart) {
    const ref = await getReleasedWeek(db, weekStart, foodCategory);
    if (!ref) return null;
    weekId = ref.id;
    resolvedWeekStart = ref.weekStart;
  } else {
    const at = env.now?.() ?? Date.now();
    const thisWeekStart = weekStartFor(appTodayIso((await getAppSettingsD1(db, at)).timezone, at), await templateFor(db, foodCategory));
    const [week] = await db.select({ id: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart }).from(s.menuWeeks)
      .where(and(eq(s.menuWeeks.status, "released"), eq(s.menuWeeks.weekStart, thisWeekStart), eq(s.menuWeeks.foodCategory, foodCategory))).limit(1);
    if (!week) return null;
    weekId = week.id;
    resolvedWeekStart = week.weekStart;
  }
  const rows = await db
    .select({
      dayOfWeek: s.menuItems.dayOfWeek, slot: s.dishCategories.key, position: s.menuItems.position, dishName: s.dishes.name, image: s.dishes.image, dishPublicId: s.dishes.id,
      planName: s.plans.name, planLabel: s.plans.tagLabel, planColor: s.plans.tagColor,
      kcal: s.dishes.kcalPer100g, protein: s.dishes.proteinG, carbs: s.dishes.carbsG, fat: s.dishes.fatG, fibre: s.dishes.fibreG, description: s.dishes.description,
    })
    .from(s.menuItems)
    .innerJoin(s.dishes, eq(s.menuItems.dishId, s.dishes.id))
    .innerJoin(s.plans, eq(s.plans.id, s.dishes.planId))
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(eq(s.menuItems.menuWeekId, weekId)).orderBy(asc(s.menuItems.position), asc(s.menuItems.createdAt));
  // One consolidated menu: every enabled category, the poster theme of the category's template.
  const categories = await enabledCategories(db);
  const template = await templateFor(db, foodCategory);
  const cfg = (await env.mealTypes())[template];
  const { ordering } = await rulesFor(db, foodCategory);
  const perMeal = ordering === "quantity";
  const items: PosterItem[] = rows.map((r) => ({
    dayOfWeek: r.dayOfWeek as DayOfWeek, slot: r.slot, dishName: r.dishName, position: r.position, image: r.image ?? null, dishPublicId: r.dishPublicId,
    planName: r.planName, planLabel: r.planLabel, planColor: r.planColor,
    // Health values are per meal (facts); everything else is measured per 100 g (nutrition).
    nutrition: perMeal ? null : nutritionOf(r as never),
    facts: perMeal ? env.dishFactLines(r.description, r) : [],
  }));
  return { theme: { accent: cfg.accent, titlePrefix: cfg.titlePrefix }, weekStart: resolvedWeekStart, ordering, slots: categories, items };
}

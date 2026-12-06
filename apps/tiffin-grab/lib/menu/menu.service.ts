import { appTodayIso } from "@/lib/dates/today";
import { cutoffMsFor, ValidationError } from "@foundry/commons";
import { ConflictError } from "@/lib/errors";
import { configCache, sharedCache } from "@/lib/cache";
import { BaseRepository, UpdatableRepository } from "@foundry/database";
import { and, asc, desc, eq, gte, inArray, sql, gt } from "drizzle-orm";
import { db } from "@/db/client";
import { enqueueMany } from "@relay/engine";
import { activeCustomers } from "@/lib/notifications/active-customers";
import { EVENTS } from "@/lib/notifications/events";
import { markOutboxDirty } from "@/lib/notifications/outbox-dirty";
import { enqueueViaRelay } from "@/lib/relay/enqueue";
import { emailViaRelay } from "@/lib/runtime/env";
import { notificationTables, usersRef } from "@/lib/notifications/tables";
import { formatDateOnly } from "@/lib/format/datetime";
import { weekStartFor } from "@/lib/menu/week";
import { assertFoodCategory, templateFor } from "@/lib/catalog/food-category-ref";
import { dishCategories, dishes, mealSelections, mealSizeItems, mealSizes, menuItems, menuWeeks, organization, plans, deliveries, deliveryDishPicks, orders } from "@/db/schema";
import { requireCategoryIds } from "@/lib/menu/category-ids";
import { getAppSettings } from "@/lib/settings";
import { getMealTypes } from "@/lib/menu/meal-types-settings";
import { dishCategoriesService } from "./dish-categories.service";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { PosterItem } from "@/lib/menu/poster";
import { SessionBaseService, SessionUpdatableService } from "../services/session-service";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";
import { TEMPLATES } from "@/lib/catalog/templates";
import { clearRemovedDishes, removedDishImpact } from "@/lib/menu/meal-picks.service";

const menuWeeksEntity = new SessionUpdatableService(new UpdatableRepository(db, menuWeeks, menuWeeks.publicId, menuWeeks.id));
const menuItemsEntity = new SessionBaseService(new BaseRepository(db, menuItems, menuItems.publicId, menuItems.id));

const publishedCache = sharedCache("published-week");
// Exact released-week lookups, read on every Menu and Deliveries render; a status write evicts it at once.
const releasedWeekCache = configCache("released-week");

export async function evictReleasedWeeks() {
  await releasedWeekCache.evictAll();
}

async function evictPublishedCache() {
  await publishedCache.evictAll();
  await evictReleasedWeeks();
  revalidatePublicSite();
}
// Pick counts move slowly (weekly picks over 12 weeks); an hour stale is fine and spares the aggregate.
const pickCountCache = sharedCache("dish-pick-counts", 3_600_000);

/** Released menu_week identity — shared by Menu poster + Deliveries calendar resolution. */
export type ReleasedWeekRef = {
  id: bigint;
  publicId: string;
  weekStart: string;
};

function loadReleasedWeek(weekStart: string, foodCategory: string): Promise<ReleasedWeekRef | null> {
  return releasedWeekCache.getOrSet(`${weekStart}:${foodCategory}`, async () => {
    const [week] = await db
      .select({ id: menuWeeks.id, publicId: menuWeeks.publicId, weekStart: menuWeeks.weekStart })
      .from(menuWeeks)
      .where(and(eq(menuWeeks.weekStart, weekStart), eq(menuWeeks.foodCategory, foodCategory), eq(menuWeeks.status, "released")))
      .limit(1);
    return week ?? null;
  });
}

/**
 * Content edits are draft-only. The UI hid the controls on a released week, but nothing
 * server-side stopped the mutation — a stale tab or a direct action call could rewrite a
 * live menu under existing meal_selections, and a removed dish then silently resolved to
 * the day's default with the subscriber never told. Every content mutation goes through
 * assertDraft/draftWeekId so the rule cannot be forgotten at one call site.
 *
 * One message per locked state, so the UI can tell the admin what to do about it.
 */
function lockError(status: string): ValidationError {
  return status === "ready"
    ? new ValidationError("This menu is marked ready — move it back to draft to edit")
    : new ValidationError("This menu is released — edits are locked");
}

async function assertDraft(weekId: bigint) {
  const [week] = await db.select({ status: menuWeeks.status }).from(menuWeeks).where(eq(menuWeeks.id, weekId)).limit(1);
  if (!week) throw new ValidationError("Week not found");
  if (week.status !== "draft") throw lockError(week.status);
}

/** Resolve a week public id to its row id, asserting it is still editable. */
/** The one day a meal menu lists its dishes on; null for a day menu. */
async function mealMenuDay(foodCategory: string): Promise<DayOfWeek | null> {
  const template = TEMPLATES[await templateFor(foodCategory)];
  return template.ordering === "quantity" ? template.weekStartDay : null;
}

const ONCE = "A dish can be listed once in this menu";
const wrongDay = (day: DayOfWeek) => `This menu lists its dishes on ${day === "sun" ? "Sunday" : "Monday"}`;

async function draftWeekId(weekPublicId: string): Promise<bigint> {
  const [week] = await db.select({ id: menuWeeks.id, status: menuWeeks.status }).from(menuWeeks)
    .where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
  if (!week) throw new ValidationError("Week not found");
  if (week.status !== "draft") throw lockError(week.status);
  return week.id;
}

/**
 * One row of the builder's working copy. `id` is the menu_item public id, or null for a
 * row the admin has added but not saved yet. There is deliberately no `position`: order is
 * the array order within each (day, slot) group, assigned server-side, so two fast clicks
 * cannot collide on a client-computed position.
 */
export type DraftMenuItem = {
  id: string | null;
  dayOfWeek: DayOfWeek;
  slot: string;
  dishId: string;
  isDefault: boolean;
};

export type SavedMenuItem = DraftMenuItem & { id: string; position: number };

/** Marketing mail: the engine drops it for anyone unsubscribed, suppressed or opted out of marketing. */
async function announceRelease(weekPublicId: string, weekStart: string, foodCategory: string) {
  const weekLabel = formatDateOnly(weekStart, { mode: "long" });
  const customers = await activeCustomers(foodCategory);
  await db.transaction(async (tx) => {
    const rows = customers.map((c) => ({
      event: "menu_released" as const,
      kind: "marketing" as const,
      channels: EVENTS.menu_released.channels,
      recipientId: c.userId,
      title: "This week's menu is out",
      body: `The menu for the week of ${weekLabel} is live. Pick your meals before the cutoff.`,
      href: "/me/deliveries",
      data: { menuWeek: { weekStartIso: weekLabel } },
      dedupeKey: `menu_released:${weekPublicId}:${c.userId}`,
    }));
    if (emailViaRelay()) await enqueueViaRelay(tx, rows);
    else await enqueueMany(tx, notificationTables, usersRef, rows);
    markOutboxDirty();
  });
}

export const menuService = {
  async upsertWeek(input: { weekStart: string; foodCategory: string }) {
    // Ordering/edit locks roll per-day at cutoffHour (delivery TZ) — see
    // selectionsService. menu_weeks.orderCutoff is a NOT NULL column we keep
    // populated with a representative value (the first delivery day's cutoff),
    // derived TZ-correctly so it is never the admin's ambiguous local time.
    const [existing] = await db.select().from(menuWeeks)
      .where(and(eq(menuWeeks.weekStart, input.weekStart), eq(menuWeeks.foodCategory, input.foodCategory))).limit(1);
    const { template } = await assertFoodCategory(input.foodCategory);
    if (weekStartFor(input.weekStart, template) !== input.weekStart) {
      throw new ValidationError(TEMPLATES[template].weekStartDay === "sun" ? "Health weeks start on a Sunday" : "Indian-style weeks start on a Monday");
    }
    const { timezone, cutoffHour } = await getAppSettings();
    const cutoffMs = cutoffMsFor(input.weekStart, cutoffHour, timezone);
    if (existing) return menuWeeksEntity.update(existing.publicId, { orderCutoff: cutoffMs });
    return menuWeeksEntity.create({ weekStart: input.weekStart, foodCategory: input.foodCategory, orderCutoff: cutoffMs });
  },

  async addItem(input: { menuWeekId: string; dayOfWeek: DayOfWeek; slot: string; dishId: string; position: number }) {
    const [week] = await db.select({ id: menuWeeks.id, status: menuWeeks.status, foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.publicId, input.menuWeekId)).limit(1);
    if (!week) throw new ValidationError("Week not found");
    if (week.status !== "draft") throw new ValidationError("This menu is released — edits are locked");
    const allowed = new Set((await dishCategoriesService.enabledCategories()).map((s) => s.key));
    if (!allowed.has(input.slot)) throw new ValidationError(`Category "${input.slot}" is not enabled`);
    const categoryId = (await requireCategoryIds([input.slot])).get(input.slot)!;
    const [dish] = await db.select({ id: dishes.id, category: dishes.category }).from(dishes).where(eq(dishes.publicId, input.dishId)).limit(1);
    if (!dish) throw new ValidationError("Dish not found");
    // A categorized dish may only be placed in its own category's slot; a
    // null-category dish stays placeable in any slot (back-compat — I5).
    if (dish.category != null && dish.category !== input.slot) throw new ValidationError("Dish category does not match slot");
    const mealDay = await mealMenuDay(week.foodCategory);
    if (mealDay) {
      if (input.dayOfWeek !== mealDay) throw new ValidationError(wrongDay(mealDay));
      const listed = await db.select({ categoryId: menuItems.categoryId }).from(menuItems).where(and(eq(menuItems.menuWeekId, week.id), eq(menuItems.dishId, dish.id)));
      if (listed.some((i) => i.categoryId !== categoryId)) throw new ValidationError(ONCE);
    }
    const [dupe] = await db.select({ id: menuItems.id }).from(menuItems)
      .where(and(eq(menuItems.menuWeekId, week.id), eq(menuItems.dayOfWeek, input.dayOfWeek), eq(menuItems.categoryId, categoryId), eq(menuItems.dishId, dish.id))).limit(1);
    if (dupe) return null;
    return menuItemsEntity.create({
      menuWeekId: week.id, dayOfWeek: input.dayOfWeek, categoryId, dishId: dish.id, isDefault: false, position: input.position,
    });
  },

  async removeItem(publicId: string) {
    const [item] = await db.select({ menuWeekId: menuItems.menuWeekId }).from(menuItems).where(eq(menuItems.publicId, publicId)).limit(1);
    if (!item) throw new ValidationError("Menu item not found");
    await assertDraft(item.menuWeekId);
    await menuItemsEntity.delete(publicId);
  },

  async reorderItems(input: { menuWeekId: string; dayOfWeek: DayOfWeek; slot: string; orderedItemIds: string[] }) {
    await draftWeekId(input.menuWeekId);
    // Raw bulk position update by public id; NOT audited (matches existing bulk pattern). Documented.
    await Promise.all(input.orderedItemIds.map((pid, idx) => db.update(menuItems).set({ position: idx }).where(eq(menuItems.publicId, pid))));
  },

  async setDefault(input: { itemId: string }) {
    const [item] = await db
      .select({
        id: menuItems.id,
        menuWeekId: menuItems.menuWeekId,
        dayOfWeek: menuItems.dayOfWeek,
        categoryId: menuItems.categoryId,
        isDefault: menuItems.isDefault,
        weekStatus: menuWeeks.status,
        planId: dishes.planId,
      })
      .from(menuItems)
      .innerJoin(menuWeeks, eq(menuItems.menuWeekId, menuWeeks.id))
      .innerJoin(dishes, eq(dishes.id, menuItems.dishId))
      .where(eq(menuItems.publicId, input.itemId))
      .limit(1);
    if (!item) throw new ValidationError("Menu item not found");
    if (item.weekStatus !== "draft") throw new ValidationError("Defaults can only be set on a draft week");

    const wasDefault = item.isDefault;
    // One default per (week, day, slot, plan), same rule as saveWeek; toggle off if it was already default.
    // Raw bulk update, NOT audited — matches the reorderItems pattern above.
    await db.transaction(async (tx) => {
      await tx.update(menuItems).set({ isDefault: false }).where(and(
        eq(menuItems.menuWeekId, item.menuWeekId),
        eq(menuItems.dayOfWeek, item.dayOfWeek),
        eq(menuItems.categoryId, item.categoryId),
        inArray(menuItems.dishId, db.select({ id: dishes.id }).from(dishes).where(eq(dishes.planId, item.planId))),
      ));
      if (!wasDefault) {
        await tx.update(menuItems).set({ isDefault: true }).where(eq(menuItems.id, item.id));
      }
    });
  },

  /**
   * Persist a whole week's working copy in one transaction, diffing against what is stored.
   *
   * Idempotent: saving the same list twice is a no-op. Concurrency is guarded by
   * expectedUpdatedAt — the week row is stamped under the same predicate, so a second tab
   * that loaded earlier is rejected rather than silently overwriting.
   */
  async saveWeek(input: { menuWeekId: string; expectedUpdatedAt: number; items: DraftMenuItem[]; amend?: boolean }): Promise<{ updatedAt: number; items: SavedMenuItem[]; resetPicks: number }> {
    const [week] = await db
      .select({ id: menuWeeks.id, status: menuWeeks.status, foodCategory: menuWeeks.foodCategory })
      .from(menuWeeks).where(eq(menuWeeks.publicId, input.menuWeekId)).limit(1);
    if (!week) throw new ValidationError("Week not found");
    // A released week is editable only through an explicit amend, so nothing can rewrite a
    // live menu by accident. `ready` is frozen either way — it exists to be reviewed.
    if (week.status === "ready") throw lockError("ready");
    if (week.status === "released" && !input.amend) throw lockError("released");

    const allowed = new Set((await dishCategoriesService.enabledCategories()).map((s) => s.key));
    const categoryIdByKey = await requireCategoryIds(input.items.map((i) => i.slot));
    const wantedDishIds = [...new Set(input.items.map((i) => i.dishId))];
    const dishRows = wantedDishIds.length
      ? await db.select({ id: dishes.id, publicId: dishes.publicId, category: dishes.category, planId: dishes.planId })
          .from(dishes).where(inArray(dishes.publicId, wantedDishIds))
      : [];
    const dishByPublicId = new Map(dishRows.map((d) => [d.publicId, d]));

    // Same rules addItem enforces per click, applied to the whole list up front so a save
    // is all-or-nothing — a half-valid week must never land.
    const seenCell = new Set<string>();
    const seenDefault = new Set<string>();
    const mealDay = await mealMenuDay(week.foodCategory);
    const seenDish = new Set<string>();
    for (const item of input.items) {
      if (mealDay) {
        if (item.dayOfWeek !== mealDay) throw new ValidationError(wrongDay(mealDay));
        if (seenDish.has(item.dishId)) throw new ValidationError(ONCE);
        seenDish.add(item.dishId);
      }
      if (!allowed.has(item.slot)) throw new ValidationError(`Category "${item.slot}" is not enabled`);
      const dish = dishByPublicId.get(item.dishId);
      if (!dish) throw new ValidationError("Dish not found");
      // A categorized dish may only be placed in its own category's slot; a
      // null-category dish stays placeable in any slot (back-compat — I5).
      if (dish.category != null && dish.category !== item.slot) throw new ValidationError("Dish category does not match slot");
      const cellKey = `${item.dayOfWeek}:${item.slot}:${item.dishId}`;
      if (seenCell.has(cellKey)) throw new ValidationError("The same dish is listed twice in one day and category");
      seenCell.add(cellKey);
      // One default per (day, category, plan): the builder slots by (category, plan), and readers
      // take the default from a plan's own dishes, so Veg and Non-Veg each keep theirs.
      if (item.isDefault) {
        const groupKey = `${item.dayOfWeek}:${item.slot}:${dish.planId}`;
        if (seenDefault.has(groupKey)) throw new ValidationError("Only one dish can be the default for a day, category and plan");
        seenDefault.add(groupKey);
      }
    }

    const stored = await db.select({ publicId: menuItems.publicId, dishId: menuItems.dishId }).from(menuItems).where(eq(menuItems.menuWeekId, week.id));
    const storedIds = new Set(stored.map((s) => s.publicId));
    for (const item of input.items) {
      if (item.id && !storedIds.has(item.id)) throw new ConflictError("A menu item no longer exists — reload the week before saving");
    }
    const keptIds = new Set(input.items.flatMap((i) => (i.id ? [i.id] : [])));
    const removedIds = stored.map((s) => s.publicId).filter((id) => !keptIds.has(id));

    // Position is the row's index within its own (day, slot) group, in the order the client
    // sent it. Derived here, never trusted from the client.
    const nextPosition = new Map<string, number>();
    const positioned = input.items.map((item) => {
      const groupKey = `${item.dayOfWeek}:${item.slot}`;
      const position = nextPosition.get(groupKey) ?? 0;
      nextPosition.set(groupKey, position + 1);
      return { ...item, position };
    });

    // Picks this save orphans. Deleting them makes the fallback to the day's default
    // explicit and auditable, instead of resolveDeliveryMeal quietly papering over a
    // dangling dish id. Computed before the transaction so the count can be reported.
    const impact = input.amend ? await this.amendImpact({ menuWeekId: input.menuWeekId, items: input.items }) : null;

    const now = Date.now();
    await db.transaction(async (tx) => {
      // Optimistic lock and the week's own timestamp bump in one statement: if another
      // session saved since this client loaded, no row matches and nothing below runs.
      const locked = await tx.update(menuWeeks).set({ updatedAt: now })
        .where(and(eq(menuWeeks.id, week.id), eq(menuWeeks.updatedAt, input.expectedUpdatedAt)))
        .returning({ id: menuWeeks.id });
      if (locked.length === 0) throw new ConflictError("This menu changed in another tab — reload before saving");

      if (impact?.brokenIds.length) await tx.delete(mealSelections).where(inArray(mealSelections.id, impact.brokenIds));
      if (mealDay && input.amend) {
        const kept = new Set(dishRows.map((d) => d.id));
        await clearRemovedDishes(tx, week.id, stored.map((s) => s.dishId).filter((id) => !kept.has(id)));
      }

      if (removedIds.length) await tx.delete(menuItems).where(inArray(menuItems.publicId, removedIds));

      const added = positioned.filter((i) => !i.id);
      if (added.length) {
        await tx.insert(menuItems).values(added.map((i) => ({
          menuWeekId: week.id, dayOfWeek: i.dayOfWeek, categoryId: categoryIdByKey.get(i.slot)!,
          dishId: dishByPublicId.get(i.dishId)!.id, isDefault: i.isDefault, position: i.position,
        })));
      }
      // Raw bulk update, NOT audited — matches the existing reorderItems/setDefault pattern.
      for (const i of positioned) {
        if (!i.id) continue;
        await tx.update(menuItems).set({
          dayOfWeek: i.dayOfWeek, categoryId: categoryIdByKey.get(i.slot)!, dishId: dishByPublicId.get(i.dishId)!.id,
          isDefault: i.isDefault, position: i.position, updatedAt: now,
        }).where(eq(menuItems.publicId, i.id));
      }
    });

    // An amend changed a live menu, so the public poster's cached copy is now wrong.
    if (input.amend) {
      await evictPublishedCache();
    }

    // Return the persisted list so the client can adopt the new rows' ids without a full refresh.
    const [saved, freshWeek] = await Promise.all([this.weekWithItems(input.menuWeekId), db
      .select({ updatedAt: menuWeeks.updatedAt }).from(menuWeeks).where(eq(menuWeeks.id, week.id)).limit(1)]);
    const dishPublicIdById = new Map(dishRows.map((d) => [d.id, d.publicId]));
    return {
      updatedAt: freshWeek[0].updatedAt,
      resetPicks: impact?.resetPicks ?? 0,
      items: saved.items.flatMap((i) => {
        const dishId = dishPublicIdById.get(i.dishId);
        return dishId ? [{ id: i.publicId, dayOfWeek: i.dayOfWeek as DayOfWeek, slot: i.slot, dishId, isDefault: i.isDefault, position: i.position }] : [];
      }),
    };
  },

  /**
   * Duplicate a week's dishes into another week — the single biggest weekly-ops saving,
   * since most weeks are last week with a few swaps. The target must be a draft.
   */
  async copyWeek(input: { fromWeekId: string; toWeekId: string }) {
    const [from] = await db.select({ id: menuWeeks.id, foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.publicId, input.fromWeekId)).limit(1);
    if (!from) throw new ValidationError("Source week not found");
    const [to] = await db.select({ foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.publicId, input.toWeekId)).limit(1);
    if (to && to.foodCategory !== from.foodCategory) throw new ValidationError("A menu can only be copied within the same category");
    const toId = await draftWeekId(input.toWeekId);
    const source = await db.select().from(menuItems).where(eq(menuItems.menuWeekId, from.id)).orderBy(asc(menuItems.position));
    if (source.length === 0) throw new ValidationError("That week has no dishes to copy");
    await db.transaction(async (tx) => {
      await tx.delete(menuItems).where(eq(menuItems.menuWeekId, toId));
      await tx.insert(menuItems).values(source.map((i) => ({
        menuWeekId: toId, dayOfWeek: i.dayOfWeek, categoryId: i.categoryId, dishId: i.dishId,
        isDefault: i.isDefault, position: i.position,
      })));
    });
    return { copied: source.length };
  },

  /**
   * Soft check for the builder: which (plan, day, category) cells would leave a
   * subscriber without a dish if this week went live now. Warnings only — release()
   * does not consult this list.
   *
   * The builder shows the union of categories across a plan type, and offers dishes filtered
   * by dishes.category — but what a subscriber actually receives is filtered by dish_plans
   * membership. So an admin can fill a day that is empty for the veg plan and get no
   * feedback unless we surface it here.
   *
   * Only days that already have dishes are checked: a week that deliberately skips Sunday
   * is not an error, but a Monday built for non-veg only is worth a warning.
   */
  async releaseProblems(weekPublicId: string): Promise<
    { kind: "missing" | "extra"; day: DayOfWeek; planName: string; planPublicId: string; categoryKey: string; categoryLabel: string; dishNames: string[] }[]
  > {
    const [week] = await db.select({ id: menuWeeks.id, foodCategory: menuWeeks.foodCategory })
      .from(menuWeeks).where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
    if (!week) throw new ValidationError("Week not found");

    const items = await db
      .select({ dayOfWeek: menuItems.dayOfWeek, slot: dishCategories.key, dishId: menuItems.dishId, dishName: dishes.name })
      .from(menuItems)
      .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
      .innerJoin(dishes, eq(dishes.id, menuItems.dishId))
      .where(eq(menuItems.menuWeekId, week.id));
    // A meal week has one day, so an empty one is a gap; on a day week, skipping a day is a choice.
    const mealDay = await mealMenuDay(week.foodCategory);
    if (!mealDay && items.length === 0) return [];
    const daysWithItems = mealDay ? [mealDay] : [...new Set(items.map((i) => i.dayOfWeek))] as DayOfWeek[];

    // Every active plan of the week's category: a hole for any of them is a hole.
    const planRows = await db.select({ id: plans.id, name: plans.name, publicId: plans.publicId })
      .from(plans).where(and(eq(plans.active, true), eq(plans.foodCategory, week.foodCategory)));

    const problems: {
      kind: "missing" | "extra";
      day: DayOfWeek;
      planName: string;
      planPublicId: string;
      categoryKey: string;
      categoryLabel: string;
      dishNames: string[];
    }[] = [];
    for (const plan of planRows) {
      const [categories, requiredRows, membership] = await Promise.all([
        dishCategoriesService.forPlan(plan.id),
        // How much of each category this plan's biggest active meal size asks for. Keyed by
        // the ITEM's own planId, not its parent meal size's — an item can independently
        // target a different plan than the meal size it's on. A category nobody orders is
        // not required, so it cannot block a release.
        db.select({ category: mealSizeItems.category })
          .from(mealSizeItems)
          .innerJoin(mealSizes, eq(mealSizeItems.mealSizeId, mealSizes.id))
          .where(and(eq(mealSizeItems.planId, plan.id), eq(mealSizes.active, true))),
        db.select({ dishId: dishes.id }).from(dishes).where(eq(dishes.planId, plan.id)),
      ]);
      const required = new Set(requiredRows.map((r) => r.category));
      const planDishIds = new Set(membership.map((m) => m.dishId));

      for (const day of daysWithItems) {
        for (const category of categories) {
          if (!required.has(category.key)) continue;
          // Plan membership first, exactly as resolveCategoriesForDay does it. That ordering
          // is why several dishes in one fixed category can be correct: one per plan. Only
          // dishes reaching the SAME plan compete, and only then is the surplus dead.
          const served = items.filter(
            (i) => i.dayOfWeek === day && i.slot === category.key && planDishIds.has(i.dishId),
          );
          if (served.length === 0) {
            problems.push({ kind: "missing", day, planName: plan.name, planPublicId: plan.publicId, categoryKey: category.key, categoryLabel: category.label, dishNames: [] });
          } else if (!category.selectable && served.length > 1) {
            // A fixed category serves exactly one dish per subscriber (the default, else the
            // lowest position), so anything past the first never reaches this plan's plate.
            problems.push({
              kind: "extra",
              day,
              planName: plan.name,
              planPublicId: plan.publicId,
              categoryKey: category.key,
              categoryLabel: category.label,
              dishNames: served.map((i) => i.dishName),
            });
          }
        }
      }
    }
    return problems;
  },

  /**
   * Customer picks this save would invalidate. A pick survives only while the dish it points
   * at is still on the menu for that exact day and category — otherwise resolveDeliveryMeal
   * silently falls back to the day's default, changing what somebody eats unannounced.
   */
  async amendImpact(input: { menuWeekId: string; items: DraftMenuItem[] }) {
    const [week] = await db.select({ id: menuWeeks.id, foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.publicId, input.menuWeekId)).limit(1);
    if (!week) throw new ValidationError("Week not found");

    // A meal menu has no day picks: what a removed dish costs is counted in meals.
    if (await mealMenuDay(week.foodCategory)) {
      const stored = await db.select({ dishId: menuItems.dishId }).from(menuItems).where(eq(menuItems.menuWeekId, week.id));
      const wanted = input.items.map((i) => i.dishId);
      const kept = new Set(wanted.length ? (await db.select({ id: dishes.id }).from(dishes).where(inArray(dishes.publicId, wanted))).map((d) => d.id) : []);
      const { rows, ...impact } = await removedDishImpact(week.id, stored.map((s) => s.dishId).filter((id) => !kept.has(id)));
      return { resetPicks: rows, days: [] as DayOfWeek[], brokenIds: [] as bigint[], ...impact };
    }

    const picks = await db
      .select({ id: mealSelections.id, dayOfWeek: mealSelections.dayOfWeek, slot: dishCategories.key, orderId: mealSelections.orderId, dishPublicId: dishes.publicId, dishCategory: dishes.category })
      .from(mealSelections)
      .innerJoin(dishes, eq(mealSelections.dishId, dishes.id))
      .innerJoin(dishCategories, eq(dishCategories.id, mealSelections.categoryId))
      .where(eq(mealSelections.menuWeekId, week.id));

    const surviving = new Set(input.items.map((i) => `${i.dayOfWeek}:${i.slot}:${i.dishId}`));
    const onDay = new Set(input.items.map((i) => `${i.dayOfWeek}:${i.dishId}`));
    // A side pick (5 Item's 8oz sabzi taking the day's dal) is stored under its own slot with a
    // dish from another category; it survives while that dish is still on the day.
    const side = (p: (typeof picks)[number]) => p.dishCategory != null && p.dishCategory !== p.slot;
    const broken = picks.filter((p) =>
      !surviving.has(`${p.dayOfWeek}:${p.slot}:${p.dishPublicId}`) && !(side(p) && onDay.has(`${p.dayOfWeek}:${p.dishPublicId}`)));
    return {
      resetPicks: broken.length,
      affectedOrders: new Set(broken.map((p) => String(p.orderId))).size,
      days: [...new Set(broken.map((p) => p.dayOfWeek))] as DayOfWeek[],
      brokenIds: broken.map((p) => p.id),
      meals: 0,
      deliveryDates: [] as string[],
      pastCutoff: 0,
    };
  },

  async markReady(weekPublicId: string) {
    const [week] = await db.select({ status: menuWeeks.status }).from(menuWeeks).where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
    if (!week) throw new ValidationError("Week not found");
    if (week.status !== "draft") throw new ValidationError("Only a draft can be marked ready");
    await menuWeeksEntity.update(weekPublicId, { status: "ready" });
    await evictReleasedWeeks();
  },

  async backToDraft(weekPublicId: string) {
    const [week] = await db.select({ status: menuWeeks.status }).from(menuWeeks).where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
    if (!week) throw new ValidationError("Week not found");
    if (week.status !== "ready") throw new ValidationError("Only a week marked ready can go back to draft");
    await menuWeeksEntity.update(weekPublicId, { status: "draft" });
    await evictReleasedWeeks();
  },

  async release(weekPublicId: string) {
    const [week] = await db.select({ status: menuWeeks.status, weekStart: menuWeeks.weekStart, foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
    if (!week) throw new ValidationError("Week not found");
    if (week.status === "released") throw new ValidationError("This menu is already released");
    // Release is the second step: staff mark the week ready (reviewed and frozen) first, so a
    // half-built draft can never go live in one click.
    if (week.status !== "ready") throw new ValidationError("Mark the menu ready before releasing it");

    // Gaps (missing categories / surplus on a fixed slot) stay as builder warnings via
    // releaseProblems — they do not block going live. Kitchen/ops may ship a partial week
    // on purpose (e.g. weekends empty for some plans).

    await menuWeeksEntity.update(weekPublicId, { status: "released", releasedAt: Date.now() });
    await announceRelease(weekPublicId, week.weekStart, week.foodCategory);
    await evictPublishedCache();
  },

  // getPublishedWeek caches slots + theme per plan; callers that change either
  // (slot edits, meal-type theme) must evict so the public poster isn't stale.
  evictPublishedCache,

  async listWeeks(foodCategory: string) {
    const rows = await db
      .select({
        publicId: menuWeeks.publicId,
        weekStart: menuWeeks.weekStart,
        status: menuWeeks.status,
        releasedAt: menuWeeks.releasedAt,
        itemCount: sql<number>`count(${menuItems.id})`,
      })
      .from(menuWeeks)
      .leftJoin(menuItems, eq(menuItems.menuWeekId, menuWeeks.id))
      .where(eq(menuWeeks.foodCategory, foodCategory))
      .groupBy(menuWeeks.id)
      .orderBy(desc(menuWeeks.weekStart));
    return rows.map((r) => ({ ...r, itemCount: Number(r.itemCount) }));
  },

  async listWeekMenus(foodCategory: string) {
    const weeks = await db
      .select({ id: menuWeeks.id, publicId: menuWeeks.publicId, weekStart: menuWeeks.weekStart, status: menuWeeks.status, releasedAt: menuWeeks.releasedAt })
      .from(menuWeeks)
      .where(eq(menuWeeks.foodCategory, foodCategory))
      .orderBy(desc(menuWeeks.weekStart));
    const categories = await dishCategoriesService.enabledCategories();
    if (weeks.length === 0) return [];
    const rows = await db
      .select({ menuWeekId: menuItems.menuWeekId, dayOfWeek: menuItems.dayOfWeek, slot: dishCategories.key, position: menuItems.position, dishName: dishes.name })
      .from(menuItems)
      .innerJoin(dishes, eq(menuItems.dishId, dishes.id))
      .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
      .where(inArray(menuItems.menuWeekId, weeks.map((w) => w.id)))
      .orderBy(asc(menuItems.position));
    const byWeek = new Map<bigint, PosterItem[]>();
    for (const r of rows) {
      const list = byWeek.get(r.menuWeekId) ?? [];
      list.push({ dayOfWeek: r.dayOfWeek as DayOfWeek, slot: r.slot, dishName: r.dishName, position: r.position });
      byWeek.set(r.menuWeekId, list);
    }
    return weeks.map((w) => {
      const items = byWeek.get(w.id) ?? [];
      return { publicId: w.publicId, weekStart: w.weekStart, status: w.status, releasedAt: w.releasedAt, itemCount: items.length, slots: categories, items };
    });
  },

  /** Dishes the menu builder can offer: active only, with their plan. */
  async activeDishes(foodCategory: string) {
    return db.select({ id: dishes.publicId, name: dishes.name, category: dishes.category, planId: plans.publicId })
      .from(dishes).innerJoin(plans, eq(plans.id, dishes.planId))
      .where(and(eq(dishes.active, true), eq(plans.foodCategory, foodCategory))).orderBy(asc(dishes.name));
  },

  async activePlans(foodCategory: string) {
    return db.select({ id: plans.id, publicId: plans.publicId, name: plans.name }).from(plans).where(and(eq(plans.active, true), eq(plans.foodCategory, foodCategory)));
  },

  /**
   * "N needed" hint + slot list source: every (category, plan) pair any active meal size's composition
   * actually asks for. Keyed by the ITEM's own planId, not its parent meal size's — an item can
   * independently target a different plan.
   */
  async activeSizeItems(foodCategory: string) {
    return db.select({ mealSizeId: mealSizeItems.mealSizeId, category: mealSizeItems.category, planId: mealSizeItems.planId })
      .from(mealSizeItems)
      .innerJoin(mealSizes, eq(mealSizeItems.mealSizeId, mealSizes.id))
      .innerJoin(plans, eq(plans.id, mealSizeItems.planId))
      .where(and(eq(mealSizes.active, true), eq(plans.foodCategory, foodCategory)));
  },

  async dishPublicIds(): Promise<Map<bigint, string>> {
    const rows = await db.select({ bigintId: dishes.id, publicId: dishes.publicId }).from(dishes);
    return new Map(rows.map((d) => [d.bigintId, d.publicId]));
  },

  async weekWithItems(weekPublicId: string) {
    const [week] = await db.select().from(menuWeeks).where(eq(menuWeeks.publicId, weekPublicId)).limit(1);
    if (!week) return { week: undefined, items: [] };
    // Category key aliased back to `slot`: callers work in keys, storage is a foreign key.
    const items = await db
      .select({
        publicId: menuItems.publicId,
        menuWeekId: menuItems.menuWeekId,
        dayOfWeek: menuItems.dayOfWeek,
        slot: dishCategories.key,
        categoryId: menuItems.categoryId,
        dishId: menuItems.dishId,
        isDefault: menuItems.isDefault,
        position: menuItems.position,
      })
      .from(menuItems)
      .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
      .where(eq(menuItems.menuWeekId, week.id))
      .orderBy(asc(menuItems.position));
    return { week, items };
  },

  /**
   * Exact released week for a foodCategory + weekStart (Monday ISO). Same gate Deliveries and
   * customer Menu use — never falls back to another week.
   */
  async getReleasedWeek(weekStart: string, foodCategory: string): Promise<ReleasedWeekRef | null> {
    return loadReleasedWeek(weekStart, foodCategory);
  },

  /** Batch of released weeks for calendar ranges; preserves exact weekStart matching. */
  async getReleasedWeeks(weekStarts: string[], foodCategory: string): Promise<ReleasedWeekRef[]> {
    if (weekStarts.length === 0) return [];
    return db
      .select({ id: menuWeeks.id, publicId: menuWeeks.publicId, weekStart: menuWeeks.weekStart })
      .from(menuWeeks)
      .where(and(inArray(menuWeeks.weekStart, weekStarts), eq(menuWeeks.foodCategory, foodCategory), eq(menuWeeks.status, "released")));
  },

  /**
   * How often customers chose each dish (by name) on menus from `sinceWeekStart` on. meal_selections rows exist
   * only for explicit picks, never defaults, so this is real preference. Feeds the customer menu's Popular badge.
   */
  async dishPickCounts(sinceWeekStart: string, foodCategory: string): Promise<Record<string, number>> {
    return pickCountCache.getOrSet(`${sinceWeekStart}:${foodCategory}`, async () => {
      const [rows, meals] = await Promise.all([
        db
          .select({ name: dishes.name, picks: sql<number>`count(*)` })
          .from(mealSelections)
          .innerJoin(dishes, eq(dishes.id, mealSelections.dishId))
          .innerJoin(menuWeeks, eq(menuWeeks.id, mealSelections.menuWeekId))
          .where(and(gte(menuWeeks.weekStart, sinceWeekStart), eq(menuWeeks.foodCategory, foodCategory)))
          .groupBy(dishes.name),
        // Meal plans: the meals the customer chose, never the automatic ones.
        db
          .select({ name: dishes.name, picks: sql<number>`sum(${deliveryDishPicks.quantity})` })
          .from(deliveryDishPicks)
          .innerJoin(dishes, eq(dishes.id, deliveryDishPicks.dishId))
          .innerJoin(deliveries, eq(deliveries.id, deliveryDishPicks.deliveryId))
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .innerJoin(plans, eq(plans.id, orders.planId))
          .where(and(gt(deliveryDishPicks.quantity, 0), eq(deliveries.status, "scheduled"), gte(deliveries.deliveryDate, sinceWeekStart), eq(plans.foodCategory, foodCategory)))
          .groupBy(dishes.name),
      ]);
      const out: Record<string, number> = {};
      for (const r of [...rows, ...meals]) out[r.name] = (out[r.name] ?? 0) + Number(r.picks);
      return out;
    });
  },

  async getPublishedWeek(foodCategory: string, weekStart?: string, organizationId?: string | null) {
    if (organizationId) {
      const [org] = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId)).limit(1);
      if (!org) return null;
    }
    return publishedCache.getOrSet(`${weekStart ?? "current"}:${organizationId ?? "-"}:${foodCategory}`, async () => {
      const base = eq(menuWeeks.status, "released");
      // Explicit weekStart → same exact-match path as getReleasedWeek (Menu/Deliveries agree).
      // No weekStart → this week's released week (app TZ), else null. No fallback to
      // another week (marketing/PDF "current poster" only — not customer calendar).
      let weekId: bigint | undefined;
      let resolvedWeekStart: string | undefined;
      if (weekStart) {
        const ref = await loadReleasedWeek(weekStart, foodCategory);
        if (!ref) return null;
        weekId = ref.id;
        resolvedWeekStart = ref.weekStart;
      } else {
        const { timezone } = await getAppSettings();
        const thisWeekStart = weekStartFor(appTodayIso(timezone), await templateFor(foodCategory));
        const current = await db.select({ id: menuWeeks.id, weekStart: menuWeeks.weekStart }).from(menuWeeks)
          .where(and(base, eq(menuWeeks.weekStart, thisWeekStart), eq(menuWeeks.foodCategory, foodCategory)))
          .limit(1);
        const week = current[0];
        if (!week) return null;
        weekId = week.id;
        resolvedWeekStart = week.weekStart;
      }
      const rows = await db
        .select({
          dayOfWeek: menuItems.dayOfWeek,
          slot: dishCategories.key,
          position: menuItems.position,
          dishName: dishes.name,
          image: dishes.image,
          dishPublicId: dishes.publicId,
          planName: plans.name,
          planLabel: plans.tagLabel,
          planColor: plans.tagColor,
        })
        .from(menuItems)
        .innerJoin(dishes, eq(menuItems.dishId, dishes.id))
        .innerJoin(plans, eq(plans.id, dishes.planId))
        .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
        .where(eq(menuItems.menuWeekId, weekId)).orderBy(asc(menuItems.position));
      // One consolidated menu: every enabled category, the poster theme of the category's template.
      const categories = await dishCategoriesService.enabledCategories();
      const template = await templateFor(foodCategory);
      const cfg = (await getMealTypes())[template];
      const items: PosterItem[] = rows.map((r) => ({
        dayOfWeek: r.dayOfWeek as DayOfWeek,
        slot: r.slot,
        dishName: r.dishName,
        position: r.position,
        image: r.image ?? null,
        dishPublicId: r.dishPublicId,
        planName: r.planName,
        planLabel: r.planLabel,
        planColor: r.planColor,
      }));
      return { theme: { accent: cfg.accent, titlePrefix: cfg.titlePrefix }, weekStart: resolvedWeekStart!, ordering: TEMPLATES[template].ordering, slots: categories, items };
    });
  },
};

import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { MealRuleViolationError, WrongCategoryWeekError } from "@/lib/errors";
import { chunks, commit, guard } from "@/lib/menu/batch.d1";
import { forPlan } from "@/lib/menu/dish-categories.d1";
import { allowedDishIdsForMealSize } from "@/lib/menu/dish-eligibility.d1";
import { mealPickNote } from "@/lib/menu/meal-pick-note";
import type { RuleLabels } from "@/lib/menu/meal-rule-text";
import type { HydratedPick, MealRule } from "@/lib/menu/meal-rule-types";
import { listEnabledForOrder, type MealRuleD1 } from "@/lib/menu/meal-rules.d1";
import { validateMealRules } from "@/lib/menu/meal-validation";
import { addonItemsForOrder } from "@/lib/menu/order-addon-items.d1";
import { categoryCountsFromItems } from "@/lib/menu/pick-size";
import { rowPlansAfterSwapsFor } from "@/lib/menu/resolve-delivery-meal.pure";
import { sideChoicesForWeek } from "@/lib/menu/resolve-delivery-meal.d1";
import type { PureRowPlans } from "@/lib/menu/resolve-delivery-meal.pure";
import { rowPlanIds } from "@/lib/menu/row-plans";
import { applySwapsToCounts } from "@/lib/menu/swap-rules";
import { carryingTrips } from "@/lib/menu/trip-lookup.d1";
import { dateInWeek } from "@/lib/menu/week";
import { isQuantityOrder } from "@/lib/orders/ordering";

type Order = typeof s.orders.$inferSelect;
type Week = typeof s.menuWeeks.$inferSelect;

type HydratedPickD1 = {
  dishId: string;
  dishName: string;
  dishPlanId: string;
  category: string;
};

const newSelectionId = makePublicId("msl");
const newActivityId = makePublicId("oac");

async function requireCategoryIds(db: Db, keys: Iterable<string>): Promise<Map<string, string>> {
  const byKey = new Map((await db.select({ id: s.dishCategories.id, key: s.dishCategories.key }).from(s.dishCategories)).map((r) => [r.key, r.id]));
  for (const key of keys) {
    if (!byKey.has(key)) throw new ValidationError(`Category "${key}" does not exist`);
  }
  return byKey;
}

async function hydratePicks(db: Db, picks: { category: string; dishId: string }[]): Promise<HydratedPickD1[]> {
  if (picks.length === 0) return [];
  const ids = [...new Set(picks.map((p) => p.dishId))];
  const rows = (
    await Promise.all(
      chunks(ids).map((c) => db.select({ id: s.dishes.id, name: s.dishes.name, planId: s.dishes.planId }).from(s.dishes).where(inArray(s.dishes.id, c))),
    )
  ).flat();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return picks.flatMap((p) => {
    const d = byId.get(p.dishId);
    return d ? [{ dishId: p.dishId, dishName: d.name, dishPlanId: d.planId, category: p.category }] : [];
  });
}

async function ruleLabelsFor(db: Db, rules: MealRuleD1[], cats: { key: string; label: string }[]): Promise<RuleLabels> {
  const planIds = new Set<string>();
  const dishIds = new Set<string>();
  for (const r of rules) {
    for (const c of r.conditions) {
      for (const id of c.valueIds ?? []) (c.field === "dish_plan" ? planIds : dishIds).add(id);
    }
  }
  const [planRows, dishRows] = await Promise.all([
    Promise.all(chunks([...planIds]).map((c) => db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans).where(inArray(s.plans.id, c)))).then((r) => r.flat()),
    Promise.all(chunks([...dishIds]).map((c) => db.select({ id: s.dishes.id, name: s.dishes.name }).from(s.dishes).where(inArray(s.dishes.id, c)))).then((r) => r.flat()),
  ]);
  return {
    category: Object.fromEntries(cats.map((c) => [c.key, c.label])),
    plan: Object.fromEntries(planRows.map((r) => [r.id, r.name])),
    dish: Object.fromEntries(dishRows.map((r) => [r.id, r.name])),
  };
}

/** Per-pick plans of an order (row-plans.ts): custom meal rows and add-on rows; null when neither. */
export async function rowPlansForOrder(db: Db, order: { id: string; mealSizeId: string }): Promise<PureRowPlans<string> | null> {
  const [[size], items, addonRows] = await Promise.all([
    db.select({ custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, order.mealSizeId)).limit(1),
    db
      .select({ category: s.mealSizeItems.category, planId: s.mealSizeItems.planId, sortOrder: s.mealSizeItems.sortOrder })
      .from(s.mealSizeItems)
      .where(eq(s.mealSizeItems.mealSizeId, order.mealSizeId)),
    addonItemsForOrder(db, order.id),
  ]);
  return rowPlanIds([...items, ...addonRows] as unknown as Parameters<typeof rowPlanIds>[0], size?.custom ?? false) as unknown as PureRowPlans<string> | null;
}

export async function setSelection(
  db: Db,
  input: {
    order: Order;
    menuWeek: Week;
    dayOfWeek: DayOfWeek;
    slot: string;
    personIndex: number;
    pickIndex?: number;
    dishPublicId: string;
    actorId?: string | null;
    now?: number;
  },
): Promise<void> {
  const { order, menuWeek, dayOfWeek, slot, personIndex, pickIndex = 1, dishPublicId, actorId = null, now = Date.now() } = input;
  if (order.status === "cancelled") throw new ValidationError("This order is cancelled");
  if (isQuantityOrder(order)) throw new ValidationError("A meal plan's dishes are chosen by quantity");
  if (personIndex < 1 || personIndex > order.persons) throw new ValidationError("Invalid person");

  const [orderPlan] = await db.select({ foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, order.planId)).limit(1);
  if (orderPlan?.foodCategory !== menuWeek.foodCategory) throw new WrongCategoryWeekError();

  const deliveryDateIso = dateInWeek(menuWeek.weekStart, dayOfWeek);
  const deliveryRow = (await carryingTrips(db, order.id, deliveryDateIso, deliveryDateIso)).get(deliveryDateIso);
  if (!deliveryRow) throw new ValidationError("That day isn't part of your order");
  if (isCutoffPassed(deliveryRow.cutoffAt, now)) {
    throw new ValidationError("Selections are locked — the cutoff for that day has passed");
  }

  const categoryId = (await requireCategoryIds(db, [slot])).get(slot)!;

  const [dishRow] = await db.select({ id: s.dishes.id, name: s.dishes.name, planId: s.dishes.planId }).from(s.dishes).where(eq(s.dishes.id, dishPublicId)).limit(1);
  if (!dishRow) throw new ValidationError("Dish not found");
  const dishId = dishRow.id;

  const [item] = await db
    .select()
    .from(s.menuItems)
    .where(and(eq(s.menuItems.menuWeekId, menuWeek.id), eq(s.menuItems.dayOfWeek, dayOfWeek), eq(s.menuItems.categoryId, categoryId), eq(s.menuItems.dishId, dishId)))
    .limit(1);

  const allowedDishIds = await allowedDishIdsForMealSize(db, order.mealSizeId);
  const cats = await forPlan(db, order.planId);
  const cat = cats.find((c) => c.key === slot);
  if (!cat) throw new ValidationError("Unknown category");
  if (!cat.selectable) throw new ValidationError("This item is fixed and can't be changed");

  const swaps = await db
    .select({
      fromCategory: s.deliveryCategorySwaps.fromCategory,
      toCategory: s.deliveryCategorySwaps.toCategory,
      qtyFrom: s.deliveryCategorySwaps.qtyFrom,
      qtyTo: s.deliveryCategorySwaps.qtyTo,
      fromRow: s.deliveryCategorySwaps.fromRow,
      forDate: s.deliveryCategorySwaps.forDate,
      receiveTu: s.deliveryCategorySwaps.receiveTu,
    })
    .from(s.deliveryCategorySwaps)
    .where(eq(s.deliveryCategorySwaps.deliveryId, deliveryRow.id))
    .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`);
  const daySwaps = swaps.filter((w) => swapAppliesTo(w.forDate, deliveryRow.deliveryDate, deliveryDateIso));

  if (!item) {
    const sideChoices = await sideChoicesForWeek(db, order, menuWeek.id, () => daySwaps);
    if (!sideChoices?.(dayOfWeek, slot, pickIndex).some((i) => i.dishId === dishId)) {
      throw new ValidationError("Dish is not available for that day and slot");
    }
  }

  const mealItems = await db
    .select({ category: s.mealSizeItems.category })
    .from(s.mealSizeItems)
    .where(eq(s.mealSizeItems.mealSizeId, order.mealSizeId));
  const baseCounts = mealItems.length > 0 ? categoryCountsFromItems([...mealItems, ...(await addonItemsForOrder(db, order.id))]) : (order.categoryCounts ?? {});
  const max = applySwapsToCounts(baseCounts, daySwaps)[slot] ?? 0;
  if (pickIndex < 1 || pickIndex > max) throw new ValidationError("Invalid pick");

  const rowPlan = rowPlansAfterSwapsFor(await rowPlansForOrder(db, order), daySwaps)?.get(slot)?.[pickIndex - 1];
  if (rowPlan != null && !rowPlan.includes(dishRow.planId)) throw new ValidationError("That dish doesn't match this item's diet");
  if (rowPlan == null && !allowedDishIds.has(dishId)) throw new ValidationError("Dish does not match your plan");

  const rules = await listEnabledForOrder(db, { planId: order.planId, mealSizeId: order.mealSizeId });
  if (rules.length > 0) {
    const categoryIds = await requireCategoryIds(db, cats.map((c) => c.key));
    const idToKey = new Map([...categoryIds.entries()].map(([key, id]) => [id, key]));
    const existing = await db
      .select({ categoryId: s.mealSelections.categoryId, pickIndex: s.mealSelections.pickIndex, dishId: s.mealSelections.dishId })
      .from(s.mealSelections)
      .where(
        and(
          eq(s.mealSelections.orderId, order.id),
          eq(s.mealSelections.menuWeekId, menuWeek.id),
          eq(s.mealSelections.dayOfWeek, dayOfWeek),
          eq(s.mealSelections.personIndex, personIndex),
        ),
      );
    const byKey = new Map<string, { category: string; pickIndex: number; dishId: string }>();
    for (const e of existing) {
      const key = e.categoryId ? idToKey.get(e.categoryId) : undefined;
      if (!key) continue;
      byKey.set(`${key}:${e.pickIndex}`, { category: key, pickIndex: e.pickIndex, dishId: e.dishId });
    }
    byKey.set(`${slot}:${pickIndex}`, { category: slot, pickIndex, dishId });

    const effective = applySwapsToCounts(baseCounts, daySwaps);
    const live = [...byKey.values()].filter((p) => p.pickIndex >= 1 && p.pickIndex <= (effective[p.category] ?? 0));
    const picks = await hydratePicks(db, live);
    const focus = picks.find((p) => p.dishId === dishId && p.category === slot);
    const ruleCheck = validateMealRules({
      rules: rules as unknown as MealRule[],
      picks: picks as unknown as HydratedPick[],
      focus: focus as unknown as HydratedPick | undefined,
      labels: Object.fromEntries(cats.map((c) => [c.key, c.label])),
      ruleLabels: rules.every((r) => r.description?.trim()) ? undefined : await ruleLabelsFor(db, rules, cats),
    });
    if (!ruleCheck.ok) throw new MealRuleViolationError(ruleCheck.reason, ruleCheck.rulePublicId);
  }

  const [prior] = await db
    .select({ dishId: s.mealSelections.dishId, dishName: s.dishes.name })
    .from(s.mealSelections)
    .leftJoin(s.dishes, eq(s.dishes.id, s.mealSelections.dishId))
    .where(
      and(
        eq(s.mealSelections.orderId, order.id),
        eq(s.mealSelections.menuWeekId, menuWeek.id),
        eq(s.mealSelections.dayOfWeek, dayOfWeek),
        eq(s.mealSelections.categoryId, categoryId),
        eq(s.mealSelections.personIndex, personIndex),
        eq(s.mealSelections.pickIndex, pickIndex),
      ),
    )
    .limit(1);

  const stmts = [
    guard(
      "EXISTS (SELECT 1 FROM orders WHERE id = ? AND status <> 'cancelled') AND EXISTS (SELECT 1 FROM deliveries WHERE id = ? AND status = 'scheduled' AND merged_into_delivery_id IS NULL AND cutoff_at > ?)",
      [order.id, deliveryRow.id, now],
    ),
    db
      .insert(s.mealSelections)
      .values({
        id: newSelectionId(),
        orderId: order.id,
        menuWeekId: menuWeek.id,
        dayOfWeek,
        categoryId,
        personIndex,
        pickIndex,
        dishId,
        organizationId: order.organizationId,
        createdAt: now,
        updatedAt: now,
      } as never)
      .onConflictDoUpdate({
        target: [
          s.mealSelections.orderId,
          s.mealSelections.menuWeekId,
          s.mealSelections.dayOfWeek,
          s.mealSelections.categoryId,
          s.mealSelections.personIndex,
          s.mealSelections.pickIndex,
        ],
        set: { dishId, updatedAt: now },
      }),
  ];

  if (prior?.dishId !== dishId) {
    stmts.push(
      db.insert(s.orderActivities).values({
        id: newActivityId(),
        createdAt: now,
        orderId: order.id,
        deliveryId: deliveryRow.id,
        type: "meal_pick",
        note: mealPickNote({
          deliveryDateIso,
          categoryLabel: cat.label,
          personIndex,
          persons: order.persons,
          from: prior?.dishName ?? null,
          to: dishRow.name,
        }),
        createdBy: actorId,
        organizationId: order.organizationId,
      } as never),
    );
  }

  await commit(db, stmts, () => new ValidationError("Selections are locked — the cutoff for that day has passed"));
}

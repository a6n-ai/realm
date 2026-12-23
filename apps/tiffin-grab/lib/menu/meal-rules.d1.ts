import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { invalidMealRuleMaxMessage, mealRuleCategoryMessage } from "./admin-config-guards";
import { chunks, commit, guard, type Stmt } from "./batch.d1";
import { forPlan, enabledCategories } from "./dish-categories.d1";
import { assertValidRuleInput, type RuleInput } from "./meal-rule-input";
import type { MealRule, MealRuleAction, MealRuleCondition, MealRuleField, MealRuleOperator } from "./meal-rule-types";

/** Rules are read uncached here; the caller keeps its own cache and evicts it through `evict` after every write. */
export type RuleEffects = { evict?: () => Promise<void> };

/** On D1 every id is the public id (text), so a condition's values and a rule's scope are strings, not the bigints the PG engine types say. */
export type MealRuleD1 = Omit<MealRule, "conditions"> & { conditions: (Omit<MealRuleCondition, "valueIds"> & { valueIds?: string[] | null })[] };
type ScopedRule = MealRuleD1 & { scopePlanId: string | null; scopeMealSizeId: string | null };

export type BuilderCondition = {
  field: MealRuleField;
  operator: MealRuleOperator;
  values: { publicId: string; label: string }[];
  valueKeys: string[];
  valueText: string | null;
};
export type BuilderRule = {
  publicId: string;
  name: string | null;
  description: string | null;
  scopePlanPublicId: string | null;
  scopePlanName: string | null;
  scopeMealSizePublicId: string | null;
  scopeMealSizeName: string | null;
  matchMode: "all" | "any";
  action: MealRuleAction;
  actionValue: number | null;
  enabled: boolean;
  conditions: BuilderCondition[];
};
export type MealRuleListItem = {
  publicId: string;
  planId: string;
  planPublicId: string;
  planKey: string;
  planName: string;
  categoryKey: string;
  condition: "exclusive_to_plan";
  maxCount: number;
  enabled: boolean;
};

const newRuleId = makePublicId("mlr");
const done = async <T>(fx: RuleEffects, value: T): Promise<T> => {
  await fx.evict?.();
  return value;
};

// Ids are random on D1: priority, then creation order, with rowid breaking a same-millisecond tie.
const ruleOrder = [desc(s.mealRules.priority), asc(s.mealRules.createdAt), sql`rowid`] as const;
const condOrder = [asc(s.mealRuleConditions.createdAt), sql`rowid`] as const;

async function conditionsOf(db: Db, ruleIds: string[]) {
  return (await Promise.all(chunks(ruleIds).map((c) => db.select().from(s.mealRuleConditions).where(inArray(s.mealRuleConditions.ruleId, c)).orderBy(...condOrder)))).flat();
}

async function resolvePlanId(db: Db, publicId: string): Promise<string> {
  const [row] = await db.select({ id: s.plans.id }).from(s.plans).where(eq(s.plans.id, publicId)).limit(1);
  if (!row) throw new ValidationError("Plan not found");
  return row.id;
}

async function resolveMealSizeId(db: Db, publicId: string): Promise<string> {
  const [row] = await db.select({ id: s.mealSizes.id }).from(s.mealSizes).where(eq(s.mealSizes.id, publicId)).limit(1);
  if (!row) throw new ValidationError("Meal size not found");
  return row.id;
}

export async function enabledRules(db: Db): Promise<ScopedRule[]> {
  const rows = await db.select().from(s.mealRules).where(eq(s.mealRules.enabled, true)).orderBy(...ruleOrder);
  if (rows.length === 0) return [];
  const byRule = new Map<string, MealRuleD1["conditions"]>();
  for (const c of await conditionsOf(db, rows.map((r) => r.id))) {
    byRule.set(c.ruleId!, [...(byRule.get(c.ruleId!) ?? []), { field: c.field, operator: c.operator, valueIds: c.valueIds, valueKeys: c.valueKeys, valueText: c.valueText }]);
  }
  return rows
    .map((r) => ({
      publicId: r.id, name: r.name, description: r.description, matchMode: r.matchMode, action: r.action, actionValue: r.actionValue, priority: r.priority,
      scopePlanId: r.scopePlanId, scopeMealSizeId: r.scopeMealSizeId, conditions: byRule.get(r.id) ?? [],
    }))
    // A rule with no conditions would match nothing and can only confuse the picker list; writes reject it, but historical rows must not leak through.
    .filter((r) => r.conditions.length > 0);
}

/**
 * Enabled rules whose scope covers this order. A NULL scope column means "every plan" / "every meal size", so the filter is `is null OR equals`.
 * `custom`: the caller already knows the meal size's custom flag (saves re-reading it).
 */
export async function listEnabledForOrder(db: Db, scope: { planId: string; mealSizeId?: string | null; custom?: boolean }): Promise<MealRuleD1[]> {
  // A custom meal's composition (diet per row) is what the customer bought, so plan-wide limits like "one non-veg curry" must not cap it.
  if (scope.mealSizeId != null) {
    const custom = scope.custom ?? (await db.select({ custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, scope.mealSizeId)).limit(1))[0]?.custom;
    if (custom) return [];
  }
  return (await enabledRules(db))
    .filter((r) => (r.scopePlanId == null || r.scopePlanId === scope.planId) && (r.scopeMealSizeId == null || (scope.mealSizeId != null && r.scopeMealSizeId === scope.mealSizeId)))
    .map(({ scopePlanId: _p, scopeMealSizeId: _m, ...rule }) => rule);
}

/** Admin view of the rules, with every reference resolved to a label so the builder can render words instead of ids. */
export async function listBuilderRules(db: Db): Promise<BuilderRule[]> {
  const rows = await db.select().from(s.mealRules).orderBy(...ruleOrder);
  if (rows.length === 0) return [];
  const conds = await conditionsOf(db, rows.map((r) => r.id));

  const planIds = new Set<string>();
  const dishIds = new Set<string>();
  for (const c of conds) for (const id of c.valueIds ?? []) (c.field === "dish_plan" ? planIds : dishIds).add(id);
  for (const r of rows) if (r.scopePlanId) planIds.add(r.scopePlanId);

  const [planRows, dishRows, sizeRows] = await Promise.all([
    Promise.all(chunks([...planIds]).map((c) => db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans).where(inArray(s.plans.id, c)))).then((r) => r.flat()),
    Promise.all(chunks([...dishIds]).map((c) => db.select({ id: s.dishes.id, name: s.dishes.name }).from(s.dishes).where(inArray(s.dishes.id, c)))).then((r) => r.flat()),
    db.select({ id: s.mealSizes.id, name: s.mealSizes.name }).from(s.mealSizes),
  ]);
  const planById = new Map(planRows.map((r) => [r.id, r]));
  const dishById = new Map(dishRows.map((r) => [r.id, r]));
  const sizeById = new Map(sizeRows.map((r) => [r.id, r]));

  const byRule = new Map<string, BuilderCondition[]>();
  for (const c of conds) {
    // A deleted dish/plan leaves a dangling reference; surface it rather than dropping it silently, so an admin can see why a rule stopped matching.
    const values = (c.valueIds ?? []).map((id) => {
      const hit = c.field === "dish_plan" ? planById.get(id) : dishById.get(id);
      return hit ? { publicId: hit.id, label: hit.name } : { publicId: "", label: "(deleted)" };
    });
    byRule.set(c.ruleId!, [...(byRule.get(c.ruleId!) ?? []), { field: c.field, operator: c.operator, values, valueKeys: c.valueKeys ?? [], valueText: c.valueText }]);
  }

  return rows.map((r) => ({
    publicId: r.id, name: r.name, description: r.description,
    scopePlanPublicId: r.scopePlanId ? (planById.get(r.scopePlanId)?.id ?? null) : null,
    scopePlanName: r.scopePlanId ? (planById.get(r.scopePlanId)?.name ?? null) : null,
    scopeMealSizePublicId: r.scopeMealSizeId ? (sizeById.get(r.scopeMealSizeId)?.id ?? null) : null,
    scopeMealSizeName: r.scopeMealSizeId ? (sizeById.get(r.scopeMealSizeId)?.name ?? null) : null,
    matchMode: r.matchMode, action: r.action, actionValue: r.actionValue, enabled: r.enabled,
    conditions: byRule.get(r.id) ?? [],
  }));
}

/**
 * Create or replace a rule from the builder: the rule row and its replaced conditions are one batch. Every public id is resolved here and
 * must exist: the client is never trusted for shape (assertValidRuleInput) or for references.
 */
export async function saveRule(db: Db, input: RuleInput, publicId?: string, fx: RuleEffects = {}): Promise<{ publicId: string }> {
  assertValidRuleInput(input);
  const scopePlanId = input.scopePlanPublicId ? await resolvePlanId(db, input.scopePlanPublicId) : null;
  const scopeMealSizeId = input.scopeMealSizePublicId ? await resolveMealSizeId(db, input.scopeMealSizePublicId) : null;

  // Category keys are soft refs; check them against the real category list so a typo cannot create a rule that silently never matches.
  const validKeys = new Set((await enabledCategories(db)).map((c) => c.key));
  for (const c of input.conditions) {
    if (c.field !== "category") continue;
    for (const key of c.valueKeys ?? []) if (!validKeys.has(key)) throw new ValidationError(mealRuleCategoryMessage(key));
  }

  const wantedDish = new Set<string>();
  const wantedPlan = new Set<string>();
  for (const c of input.conditions) for (const pid of c.valuePublicIds ?? []) (c.field === "dish" ? wantedDish : wantedPlan).add(pid);
  const [dishRows, planRows] = await Promise.all([
    Promise.all(chunks([...wantedDish]).map((c) => db.select({ id: s.dishes.id }).from(s.dishes).where(inArray(s.dishes.id, c)))).then((r) => r.flat()),
    Promise.all(chunks([...wantedPlan]).map((c) => db.select({ id: s.plans.id }).from(s.plans).where(inArray(s.plans.id, c)))).then((r) => r.flat()),
  ]);
  const dishIds = new Set(dishRows.map((r) => r.id));
  const planIds = new Set(planRows.map((r) => r.id));
  for (const pid of wantedDish) if (!dishIds.has(pid)) throw new ValidationError("That dish no longer exists.");
  for (const pid of wantedPlan) if (!planIds.has(pid)) throw new ValidationError("That diet no longer exists.");

  const values = {
    name: input.name.trim(),
    description: input.description?.trim() || null,
    scopePlanId, scopeMealSizeId,
    matchMode: input.matchMode,
    action: input.action,
    actionValue: input.action === "max_qualifying" ? (input.actionValue ?? 0) : null,
    enabled: input.enabled ?? true,
  };
  const id = publicId ?? newRuleId();
  const stmts: Stmt[] = publicId
    // rule_id has no foreign key on D1: without this a rule deleted meanwhile would be left with orphan conditions.
    ? [guard("EXISTS (SELECT 1 FROM meal_rules WHERE id = ?)", [id]), db.update(s.mealRules).set(values as never).where(eq(s.mealRules.id, id))]
    : [db.insert(s.mealRules).values({ ...values, id } as never)];
  // Replace wholesale: diffing conditions buys nothing and can drift.
  stmts.push(
    db.delete(s.mealRuleConditions).where(eq(s.mealRuleConditions.ruleId, id)),
    ...input.conditions.map((c) => db.insert(s.mealRuleConditions).values({
      ruleId: id, field: c.field, operator: c.operator,
      valueIds: c.field === "dish" || c.field === "dish_plan" ? [...(c.valuePublicIds ?? [])] : null,
      valueKeys: c.field === "category" ? (c.valueKeys ?? []) : null,
      valueText: c.field === "dish_name" ? (c.valueText?.trim() ?? null) : null,
    } as never)),
  );
  await commit(db, stmts, () => new ValidationError("Meal rule not found"));
  return done(fx, { publicId: id });
}

/** Legacy single-condition rows only; new-shape rules do not appear in this page. */
export async function listAll(db: Db): Promise<MealRuleListItem[]> {
  const rows = await db
    .select({
      publicId: s.mealRules.id, planId: s.mealRules.planId, planPublicId: s.plans.id, planKey: s.plans.key, planName: s.plans.name,
      categoryKey: s.mealRules.categoryKey, condition: s.mealRules.condition, maxCount: s.mealRules.maxCount, enabled: s.mealRules.enabled,
    })
    .from(s.mealRules).innerJoin(s.plans, eq(s.plans.id, s.mealRules.planId))
    .orderBy(asc(s.plans.name), asc(s.mealRules.categoryKey));
  return rows.flatMap((r) =>
    r.planId != null && r.categoryKey != null && r.condition != null && r.maxCount != null
      ? [{ ...r, planId: r.planId, categoryKey: r.categoryKey, condition: r.condition, maxCount: r.maxCount }]
      : [],
  );
}

const MAX_ATTEMPTS = 3;

/**
 * Create or replace by (plan, category, condition). No unique index backs that on either database, so the batch carries its own guard:
 * it aborts if another writer created or removed the row since this one looked, and the look is repeated. Writes BOTH shapes in one batch:
 * the legacy columns the admin grid reads, and the scope + conditions the engine evaluates.
 */
export async function upsert(
  db: Db,
  input: { planId: string; categoryKey: string; condition: "exclusive_to_plan"; maxCount: number; enabled?: boolean },
  fx: RuleEffects = {},
): Promise<{ publicId: string }> {
  if (!Number.isInteger(input.maxCount) || input.maxCount < 1) throw new ValidationError(invalidMealRuleMaxMessage());
  if (!(await forPlan(db, input.planId)).some((c) => c.key === input.categoryKey)) throw new ValidationError(mealRuleCategoryMessage(input.categoryKey));
  const shape = { maxCount: input.maxCount, enabled: input.enabled ?? true, scopePlanId: input.planId, matchMode: "all", action: "max_qualifying", actionValue: input.maxCount };
  const key = [input.planId, input.categoryKey, input.condition];
  const sameRule = "plan_id = ? AND category_key = ? AND condition = ?";

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const [existing] = await db.select({ id: s.mealRules.id }).from(s.mealRules)
      .where(and(eq(s.mealRules.planId, input.planId), eq(s.mealRules.categoryKey, input.categoryKey), eq(s.mealRules.condition, input.condition)))
      .orderBy(asc(s.mealRules.createdAt), sql`rowid`).limit(1);
    const id = existing?.id ?? newRuleId();
    try {
      await commit(db, [
        existing
          ? guard("EXISTS (SELECT 1 FROM meal_rules WHERE id = ?)", [id])
          : guard(`NOT EXISTS (SELECT 1 FROM meal_rules WHERE ${sameRule})`, key),
        existing
          ? db.update(s.mealRules).set(shape as never).where(eq(s.mealRules.id, id))
          : db.insert(s.mealRules).values({ ...shape, id, planId: input.planId, categoryKey: input.categoryKey, condition: input.condition } as never),
        // Replace rather than patch: the conditions are derived from the legacy fields, so rewriting them cannot drift.
        db.delete(s.mealRuleConditions).where(eq(s.mealRuleConditions.ruleId, id)),
        db.insert(s.mealRuleConditions).values({ ruleId: id, field: "category", operator: "is", valueKeys: [input.categoryKey] } as never),
        db.insert(s.mealRuleConditions).values({ ruleId: id, field: "dish_plan", operator: "is", valueIds: [input.planId] } as never),
      ], () => new RaceLost());
      return done(fx, { publicId: id });
    } catch (e) {
      if (!(e instanceof RaceLost)) throw e;
    }
  }
  throw new ValidationError("This rule was changed at the same time. Try again.");
}

class RaceLost extends Error {}

export async function upsertByPlanPublicId(
  db: Db,
  input: { planPublicId: string; categoryKey: string; condition: "exclusive_to_plan"; maxCount: number; enabled?: boolean },
  fx: RuleEffects = {},
): Promise<{ publicId: string }> {
  const [plan] = await db.select({ id: s.plans.id }).from(s.plans).where(eq(s.plans.id, input.planPublicId)).limit(1);
  if (!plan) throw new ValidationError("Plan not found");
  return upsert(db, { planId: plan.id, categoryKey: input.categoryKey, condition: input.condition, maxCount: input.maxCount, enabled: input.enabled }, fx);
}

export async function updateRule(db: Db, publicId: string, patch: { maxCount?: number; enabled?: boolean }, fx: RuleEffects = {}): Promise<void> {
  if (patch.maxCount != null && (!Number.isInteger(patch.maxCount) || patch.maxCount < 1)) throw new ValidationError(invalidMealRuleMaxMessage());
  const [row] = await db.select({ id: s.mealRules.id }).from(s.mealRules).where(eq(s.mealRules.id, publicId)).limit(1);
  if (!row) throw new ValidationError("Meal rule not found");
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM meal_rules WHERE id = ?)", [row.id]),
    db.update(s.mealRules).set({
      // actionValue is what the engine reads; maxCount is the legacy mirror the admin grid renders. Updating one alone would show a
      // raised limit while enforcement kept the old one.
      ...(patch.maxCount != null ? { maxCount: patch.maxCount, actionValue: patch.maxCount } : {}),
      ...(patch.enabled != null ? { enabled: patch.enabled } : {}),
    } as never).where(eq(s.mealRules.id, row.id)),
  ], () => new ValidationError("Meal rule not found"));
  await fx.evict?.();
}

/** The conditions go with the rule (a cascade on Postgres, not declared on D1). */
export async function deleteRule(db: Db, publicId: string, fx: RuleEffects = {}): Promise<void> {
  await commit(db, [
    guard("EXISTS (SELECT 1 FROM meal_rules WHERE id = ?)", [publicId]),
    db.delete(s.mealRuleConditions).where(eq(s.mealRuleConditions.ruleId, publicId)),
    db.delete(s.mealRules).where(eq(s.mealRules.id, publicId)),
  ], () => new ValidationError("Meal rule not found"));
  await fx.evict?.();
}

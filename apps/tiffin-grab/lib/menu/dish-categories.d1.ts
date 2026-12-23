import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { RESOURCES } from "@/lib/catalog/resource-config";
import type { CatalogAddon } from "@/lib/catalog/types";
import { parsePatch } from "@/lib/services/parse-patch";
import { disabledCategoryMessage } from "./admin-config-guards";
import { chunks, commit, guard, type AuditHook, type Stmt } from "./batch.d1";
import { swapPairFits, type ExchangeOverride, type SwapCategory, type SwapPairRule } from "./swap-rules";
import { mealSizeItems, pairRules, swapCategories } from "./swap-env.d1";

/** What the PG service did around a write that D1 code keeps outside: cache eviction and the audit trail. */
export type CategoryEffects = {
  /** Category, membership and swap rows feed the dish-category ref and the meal-size facts caches. */
  evictDerived?: () => Promise<void>;
  audit?: AuditHook;
  actorId?: string | null;
};

const schema = RESOURCES["dish-categories"]!.schema;
const newCategoryId = makePublicId("slt");
const after = async (fx: CategoryEffects) => void (await fx.evictDerived?.());

const categoryOrder = [asc(s.dishCategories.sortOrder), asc(s.dishCategories.createdAt), sql`${s.dishCategories.id}`] as const;

async function planIdsOf(db: Db, planPublicIds: string[]): Promise<string[]> {
  const rows = (await Promise.all(chunks(planPublicIds).map((c) => db.select({ id: s.plans.id }).from(s.plans).where(inArray(s.plans.id, c))))).flat();
  if (rows.length !== planPublicIds.length) throw new ValidationError("Unknown plan");
  return rows.map((r) => r.id);
}

const planLinks = (db: Db, categoryId: string, planIds: string[]): Stmt[] => planIds.map((planId) => db.insert(s.categoryPlans).values({ categoryId, planId } as never));
/** Replace the plans a category is on, in the caller's batch, so a category never sits half-attached. */
const setPlanStatements = (db: Db, categoryId: string, planIds: string[]): Stmt[] => [db.delete(s.categoryPlans).where(eq(s.categoryPlans.categoryId, categoryId)), ...planLinks(db, categoryId, planIds)];

export async function setPlans(db: Db, categoryPublicId: string, planPublicIds: string[], fx: CategoryEffects = {}): Promise<void> {
  const [cat] = await db.select({ id: s.dishCategories.id }).from(s.dishCategories).where(eq(s.dishCategories.id, categoryPublicId)).limit(1);
  if (!cat) throw new ValidationError("Category not found");
  const planIds = await planIdsOf(db, planPublicIds);
  await commit(db, [guard("EXISTS (SELECT 1 FROM dish_categories WHERE id = ?)", [cat.id]), ...setPlanStatements(db, cat.id, planIds)], () => new ValidationError("Category not found"));
  await after(fx);
}

/** The category and its plans land in one batch; the PG service did them in two transactions. */
export async function createDishCategory(db: Db, values: Record<string, unknown>, fx: CategoryEffects = {}) {
  const { planIds, ...rest } = schema.parse(values) as { planIds: string[] } & Record<string, unknown>;
  const ids = await planIdsOf(db, planIds);
  const id = newCategoryId();
  await commit(db, [
    db.insert(s.dishCategories).values({ ...rest, id, enabled: true, createdBy: fx.actorId ?? null, updatedBy: fx.actorId ?? null } as never),
    ...planLinks(db, id, ids),
  ], () => new ValidationError("Could not create the category"));
  await after(fx);
  await fx.audit?.({ entity: "dish_categories", entityPublicId: id, operation: "create", changes: rest });
  return readCategory(db, id);
}

async function readCategory(db: Db, id: string) {
  const [row] = await db.select().from(s.dishCategories).where(eq(s.dishCategories.id, id)).limit(1);
  if (!row) throw new NotFoundError(`Not found: ${id}`);
  return row;
}

export async function updateDishCategory(db: Db, id: string, patch: Record<string, unknown>, fx: CategoryEffects = {}) {
  const actor = { updatedBy: fx.actorId ?? null };
  // The generic catalog retire/restore action toggles `active`; this table has no `active` column, so it maps onto `enabled`.
  if ("active" in patch) {
    await setColumns(db, id, { enabled: Boolean(patch.active), ...actor });
    await after(fx);
    await fx.audit?.({ entity: "dish_categories", entityPublicId: id, operation: "update", changes: { enabled: Boolean(patch.active) } });
    return readCategory(db, id);
  }
  const { planIds, ...rest } = parsePatch(schema, patch) as { planIds?: string[] } & Record<string, unknown>;
  const stmts: Stmt[] = [guard("EXISTS (SELECT 1 FROM dish_categories WHERE id = ?)", [id])];
  if (Object.keys(rest).length) stmts.push(db.update(s.dishCategories).set({ ...rest, ...actor } as never).where(eq(s.dishCategories.id, id)));
  // Validate before anything is sent, so an unknown plan leaves the category edit unwritten.
  const ids = planIds ? await planIdsOf(db, planIds) : null;
  if (ids) stmts.push(...setPlanStatements(db, id, ids));
  await readCategory(db, id);
  await commit(db, stmts, () => new NotFoundError(`Not found: ${id}`));
  await after(fx);
  if (Object.keys(rest).length) await fx.audit?.({ entity: "dish_categories", entityPublicId: id, operation: "update", changes: rest });
  return readCategory(db, id);
}

async function setColumns(db: Db, id: string, set: Record<string, unknown>): Promise<void> {
  await readCategory(db, id);
  await commit(db, [guard("EXISTS (SELECT 1 FROM dish_categories WHERE id = ?)", [id]), db.update(s.dishCategories).set(set as never).where(eq(s.dishCategories.id, id))], () => new NotFoundError(`Not found: ${id}`));
}

/** Soft: a category is retired, never removed. */
export async function deleteDishCategory(db: Db, id: string, fx: CategoryEffects = {}): Promise<number> {
  await setColumns(db, id, { enabled: false, updatedBy: fx.actorId ?? null });
  await after(fx);
  await fx.audit?.({ entity: "dish_categories", entityPublicId: id, operation: "update", changes: { enabled: false } });
  return 1;
}

async function groupedPlans<K extends string>(rows: { k: K; v: string }[]): Promise<Map<K, string[]>> {
  const out = new Map<K, string[]>();
  for (const r of rows) out.set(r.k, [...(out.get(r.k) ?? []), r.v]);
  return out;
}

export async function plansByCategory(db: Db): Promise<Map<string, string[]>> {
  const rows = await db.select({ k: s.dishCategories.id, v: s.plans.id }).from(s.categoryPlans)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.categoryPlans.categoryId))
    .innerJoin(s.plans, eq(s.plans.id, s.categoryPlans.planId));
  return groupedPlans(rows);
}

/** Keyed by category key, not id: the swaps admin page reads category options by key. */
export async function plansByCategoryKey(db: Db): Promise<Map<string, string[]>> {
  const rows = await db.select({ k: s.dishCategories.key, v: s.plans.id }).from(s.categoryPlans)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.categoryPlans.categoryId))
    .innerJoin(s.plans, eq(s.plans.id, s.categoryPlans.planId));
  return groupedPlans(rows);
}

/** Plan keys per category key: the plans each category can be added to (custom meal item rows). */
export async function planKeysByCategoryKey(db: Db): Promise<Map<string, string[]>> {
  const rows = await db.select({ k: s.dishCategories.key, v: s.plans.key }).from(s.categoryPlans)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.categoryPlans.categoryId))
    .innerJoin(s.plans, eq(s.plans.id, s.categoryPlans.planId));
  return groupedPlans(rows);
}

/** Active add-ons grouped by the dish-category key they are offered with. */
export async function addonsByDishCategory(db: Db): Promise<Map<string, CatalogAddon[]>> {
  const rows = await db
    .select({ categoryKey: s.addons.category, addonKey: s.addons.key, addonName: s.addons.name, planKey: s.plans.key, tuAmount: s.addons.tuAmount, pricePerTiffin: s.addons.pricePerTiffin, maxQty: s.addons.maxQty })
    .from(s.addons).leftJoin(s.plans, eq(s.plans.id, s.addons.planId))
    .where(eq(s.addons.active, true)).orderBy(asc(s.addons.name));
  const out = new Map<string, CatalogAddon[]>();
  for (const r of rows) {
    const bucket = out.get(r.categoryKey) ?? [];
    bucket.push({ key: r.addonKey, name: r.addonName, category: r.categoryKey, planKey: r.planKey, tuAmount: Number(r.tuAmount), pricePerTiffin: Number(r.pricePerTiffin), maxQty: r.maxQty } as CatalogAddon);
    out.set(r.categoryKey, bucket);
  }
  return out;
}

/** Slots for one plan, via category_plans membership. */
export async function forPlan(db: Db, planId: string) {
  const rows = await db.select({ c: s.dishCategories }).from(s.dishCategories)
    .innerJoin(s.categoryPlans, eq(s.categoryPlans.categoryId, s.dishCategories.id))
    .where(and(eq(s.categoryPlans.planId, planId), eq(s.dishCategories.enabled, true)))
    .orderBy(...categoryOrder);
  return rows.map(({ c }) => ({
    key: c.key, label: c.label, selectable: c.selectable, sortOrder: c.sortOrder,
    // TU facts for admin composition hints (natural-unit readouts) — not a second ratio store.
    tuUnitType: c.tuUnitType, tuUnitSize: c.tuUnitSize, tuUnitLabel: c.tuUnitLabel,
  }));
}

/** Slots for a whole menu week: a week belongs to one food category and serves every plan of it, so the union of those plans' slots. */
export async function forFoodCategory(db: Db, foodCategory: string) {
  const rows = await db.select().from(s.dishCategories)
    .where(and(
      eq(s.dishCategories.enabled, true),
      sql`${s.dishCategories.id} IN (SELECT cp.category_id FROM category_plans cp JOIN plans p ON p.id = cp.plan_id WHERE p.food_category = ${foodCategory})`,
    ))
    .orderBy(...categoryOrder);
  return rows.map((c) => ({ key: c.key, label: c.label, selectable: c.selectable, sortOrder: c.sortOrder }));
}

export async function enabledCategories(db: Db) {
  const rows = await db.select().from(s.dishCategories).where(eq(s.dishCategories.enabled, true)).orderBy(...categoryOrder);
  return rows.map((c) => ({
    key: c.key, label: c.label, icon: c.icon, selectable: c.selectable, sortOrder: c.sortOrder,
    tuUnitType: c.tuUnitType, tuUnitSize: c.tuUnitSize, tuUnitLabel: c.tuUnitLabel,
  }));
}

/** Is (fromKey, toKey) configured for the plan, by a rule for that plan or for all plans? Meal-size rows are not plan-level config. For idempotent seeding checks. */
export async function swapPairExists(db: Db, fromKey: string, toKey: string, planId: string): Promise<boolean> {
  const rows = await db.all(sql`
    SELECT p.id FROM category_swap_pairs p
    JOIN dish_categories f ON f.id = p.from_category_id
    JOIN dish_categories t ON t.id = p.to_category_id
    WHERE f.key = ${fromKey} AND t.key = ${toKey} AND p.meal_size_id IS NULL AND (p.plan_id IS NULL OR p.plan_id = ${planId})
    LIMIT 1`);
  return rows.length > 0;
}

export async function listSwapPairs(db: Db) {
  const [pairs, cats, planRows, sizeRows] = await Promise.all([
    db.select().from(s.categorySwapPairs).orderBy(asc(s.categorySwapPairs.createdAt), sql`rowid`),
    db.select({ id: s.dishCategories.id, key: s.dishCategories.key, label: s.dishCategories.label }).from(s.dishCategories),
    db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans),
    db.select({ id: s.mealSizes.id, name: s.mealSizes.name }).from(s.mealSizes),
  ]);
  const sizeById = new Map(sizeRows.map((m) => [m.id, m]));
  const catById = new Map(cats.map((c) => [c.id, c]));
  const planById = new Map(planRows.map((p) => [p.id, p]));
  return pairs.map((p) => ({
    id: p.id,
    fromKey: catById.get(p.fromCategoryId ?? "")?.key ?? "",
    fromLabel: catById.get(p.fromCategoryId ?? "")?.label ?? "",
    toKey: catById.get(p.toCategoryId ?? "")?.key ?? "",
    toLabel: catById.get(p.toCategoryId ?? "")?.label ?? "",
    // Null = the rule applies to every plan.
    planId: p.planId == null ? null : (planById.get(p.planId)?.id ?? ""),
    planName: p.planId == null ? "All plans" : (planById.get(p.planId)?.name ?? ""),
    exchangeOverrides: p.exchangeOverrides,
    naturalFallback: p.naturalFallback,
    receivesMissing: p.receivesMissing,
    mealSizeId: p.mealSizeId == null ? null : (sizeById.get(p.mealSizeId)?.id ?? null),
    mealSizeName: p.mealSizeId == null ? null : (sizeById.get(p.mealSizeId)?.name ?? null),
  }));
}

async function resolvePlanId(db: Db, planId: string | null | undefined): Promise<string | null> {
  if (!planId) return null;
  const [plan] = await db.select({ id: s.plans.id }).from(s.plans).where(eq(s.plans.id, planId)).limit(1);
  if (!plan) throw new ValidationError("Plan not found");
  return plan.id;
}

/** A meal size belongs to exactly one plan, so the stored plan follows it; an explicit plan that disagrees is a caller mistake. */
async function resolveScope(db: Db, planId: string | null | undefined, mealSizeId: string | null | undefined): Promise<{ planId: string | null; mealSizeId: string | null }> {
  const plan = await resolvePlanId(db, planId);
  if (!mealSizeId) return { planId: plan, mealSizeId: null };
  const [size] = await db.select({ id: s.mealSizes.id, planId: s.mealSizes.planId }).from(s.mealSizes).where(eq(s.mealSizes.id, mealSizeId)).limit(1);
  if (!size) throw new ValidationError("Meal size not found");
  if (plan != null && plan !== size.planId) throw new ValidationError("Meal size is not on this plan");
  return { planId: size.planId, mealSizeId: size.id };
}

/** Edit scope: an omitted meal size keeps the row's current one, null clears it. */
async function editScope(db: Db, id: string, planId: string | null | undefined, mealSizeId: string | null | undefined) {
  if (mealSizeId !== undefined) return resolveScope(db, planId, mealSizeId);
  const [row] = await db.select({ mealSizeId: s.categorySwapPairs.mealSizeId }).from(s.categorySwapPairs).where(eq(s.categorySwapPairs.id, id)).limit(1);
  return resolveScope(db, planId, row?.mealSizeId ?? null);
}

/** SQLite names the columns, not the index: any unique failure on this table is a duplicate pair (the three partial indexes are the only unique ones). */
function isDuplicateSwapPair(err: unknown): boolean {
  for (let e = err as { message?: string; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (/UNIQUE constraint failed: category_swap_pairs\./i.test(String(e.message ?? ""))) return true;
  }
  return false;
}
const DUPLICATE = "This swap rule already exists for this direction and plan.";

type SwapOpts = { exchangeOverrides?: ExchangeOverride[]; naturalFallback?: boolean; receivesMissing?: boolean; mealSizeId?: string | null; actorId?: string | null };

async function enabledPair(db: Db, fromKey: string, toKey: string) {
  const rows = await db.select({ key: s.dishCategories.key, id: s.dishCategories.id, enabled: s.dishCategories.enabled }).from(s.dishCategories).where(inArray(s.dishCategories.key, [fromKey, toKey]));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const from = byKey.get(fromKey);
  const to = byKey.get(toKey);
  if (!from || !from.enabled) throw new ValidationError(disabledCategoryMessage(fromKey));
  if (!to || !to.enabled) throw new ValidationError(disabledCategoryMessage(toKey));
  return { from, to };
}

const newPairId = makePublicId("csp");

export async function addSwapPair(db: Db, fromKey: string, toKey: string, planId?: string | null, opts: SwapOpts = {}, fx: Pick<CategoryEffects, "audit" | "evictDerived"> = {}) {
  const [{ from, to }, scope] = await Promise.all([enabledPair(db, fromKey, toKey), resolveScope(db, planId, opts.mealSizeId)]);
  const id = newPairId();
  try {
    await commit(db, [db.insert(s.categorySwapPairs).values({
      id, fromCategoryId: from.id, toCategoryId: to.id, ...scope,
      exchangeOverrides: opts.exchangeOverrides ?? [], naturalFallback: opts.naturalFallback ?? true, receivesMissing: opts.receivesMissing ?? false,
      createdBy: opts.actorId ?? null, updatedBy: opts.actorId ?? null,
    } as never)], () => new ValidationError(DUPLICATE));
  } catch (e) {
    if (isDuplicateSwapPair(e)) throw new ValidationError(DUPLICATE);
    throw e;
  }
  await after(fx);
  const [created] = await db.select().from(s.categorySwapPairs).where(eq(s.categorySwapPairs.id, id)).limit(1);
  return created!;
}

/** Edits an existing swap rule's category pair and/or plan (null plan = all plans). */
export async function editSwapPair(db: Db, id: string, fromKey: string, toKey: string, planId?: string | null, opts: SwapOpts = {}, fx: Pick<CategoryEffects, "audit" | "evictDerived"> = {}) {
  const [{ from, to }, scope] = await Promise.all([enabledPair(db, fromKey, toKey), editScope(db, id, planId, opts.mealSizeId)]);
  try {
    await commit(db, [
      guard("EXISTS (SELECT 1 FROM category_swap_pairs WHERE id = ?)", [id]),
      db.update(s.categorySwapPairs).set({
        fromCategoryId: from.id, toCategoryId: to.id, ...scope,
        // Omitted = keep what is there; applied swaps keep their own receive_tu snapshot either way.
        ...(opts.exchangeOverrides ? { exchangeOverrides: opts.exchangeOverrides } : {}),
        ...(opts.naturalFallback != null ? { naturalFallback: opts.naturalFallback } : {}),
        ...(opts.receivesMissing != null ? { receivesMissing: opts.receivesMissing } : {}),
        updatedBy: opts.actorId ?? null,
      } as never).where(eq(s.categorySwapPairs.id, id)),
    ], () => new ValidationError("Swap pair not found"));
  } catch (e) {
    if (isDuplicateSwapPair(e)) throw new ValidationError(DUPLICATE);
    throw e;
  }
  await after(fx);
  const [updated] = await db.select().from(s.categorySwapPairs).where(eq(s.categorySwapPairs.id, id)).limit(1);
  return updated!;
}

export async function removeSwapPair(db: Db, id: string, fx: Pick<CategoryEffects, "evictDerived"> = {}): Promise<void> {
  await commit(db, [guard("EXISTS (SELECT 1 FROM category_swap_pairs WHERE id = ?)", [id]), db.delete(s.categorySwapPairs).where(eq(s.categorySwapPairs.id, id))], () => new ValidationError("Swap pair not found"));
  await after(fx);
}

/** Swap-side facts for every enabled category on a meal size's plan; plan membership is the gate. */
export async function swapCategoriesForMealSize(db: Db, mealSizeId: string): Promise<Map<string, SwapCategory>> {
  return swapCategories(db, mealSizeId, await mealSizeItems(db, mealSizeId));
}

/** Every plan a meal size draws dishes from: its own plus those its item rows target. */
export async function reachablePlanIdsForMealSize(db: Db, mealSizeId: string): Promise<string[]> {
  const rows = await db.selectDistinct({ planId: s.mealSizeItems.planId }).from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, mealSizeId));
  return rows.map((r) => r.planId);
}

/** The pair's exchange rule on this meal size; null when the pair is not allowed there. */
export async function swapPairRuleForMealSize(db: Db, fromKey: string, toKey: string, mealSizeId: string): Promise<SwapPairRule | null> {
  return (await pairRules(db, mealSizeId, await mealSizeItems(db, mealSizeId))).get(`${fromKey}>${toKey}`) ?? null;
}

/** Pairs the swap drawer may offer for one meal size: the same gate applyDeliverySwap enforces. */
export async function swapPairsForMealSize(
  db: Db,
  mealSizeId: string,
): Promise<{ fromCategory: string; toCategory: string; exchangeOverrides: ExchangeOverride[]; naturalFallback: boolean; receivesMissing: boolean }[]> {
  const items = await mealSizeItems(db, mealSizeId);
  const [cats, allowed] = await Promise.all([swapCategories(db, mealSizeId, items), pairRules(db, mealSizeId, items)]);
  return [...allowed].flatMap(([k, rule]) => {
    const [fromCategory, toCategory] = k.split(">") as [string, string];
    const from = cats.get(fromCategory);
    const to = cats.get(toCategory);
    return from && to && swapPairFits(from, to, rule.receivesMissing) ? [{ fromCategory, toCategory, exchangeOverrides: rule.overrides, naturalFallback: rule.naturalFallback, receivesMissing: rule.receivesMissing }] : [];
  });
}

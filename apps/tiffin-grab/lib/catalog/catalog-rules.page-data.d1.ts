import { zonedDateIso } from "@foundry/commons";
import { and, asc, desc, eq, inArray, isNull, notInArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { AdminTuCategory } from "@/app/(dashboard)/dashboard/catalog/admin-tu-hints";
import { buildRows, type DiscountDto, type FoodCategoryOption } from "@/app/(dashboard)/dashboard/catalog/discounts/build-rows";
import type { Draft } from "@/app/(dashboard)/dashboard/catalog/meal-rules/rule-builder";
import type { ListRule } from "@/app/(dashboard)/dashboard/catalog/meal-rules/rules-list";
import type { SwapPairRow } from "@/app/(dashboard)/dashboard/catalog/swaps/swap-rule-grid";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { TEMPLATES } from "@/lib/catalog/templates";
import { enabledCategories, listSwapPairs, plansByCategoryKey } from "@/lib/menu/dish-categories.d1";
import { generateDescription, type RuleLabels } from "@/lib/menu/meal-rule-text";
import type { MealRuleAction, MealRuleField, MealRuleOperator } from "@/lib/menu/meal-rule-types";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

const ANY = "__any__";
const COUPON_LIMIT = 25;

const scopedOrgOrShared = (col: AnyColumn, visible: Visible): SQL | undefined => {
  if (visible === "all") return undefined;
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  return or(isNull(col), inArray(col, visible));
};

export function tiffinsPerWeekPageData(settings: { minTiffinsPerWeek: number; maxTiffinsPerWeek: number }) {
  return { min: settings.minTiffinsPerWeek, max: settings.maxTiffinsPerWeek };
}

export async function loadDiscountDataD1(db: Db, visible: Visible, timezone: string) {
  if (noVisibleOrgs(visible)) {
    return { freqs: [], durs: [], sizes: [], strategies: [], dtos: [] as DiscountDto[], categories: [] as FoodCategoryOption[] };
  }
  const [freqs, durs, sizes, strategyRows, dRows, categoryRows] = await Promise.all([
    db
      .select({ id: s.deliveryFrequencies.id, publicId: s.deliveryFrequencies.id, name: s.deliveryFrequencies.name, foodCategory: s.deliveryFrequencies.foodCategory })
      .from(s.deliveryFrequencies)
      .where(scopedOrgOrShared(s.deliveryFrequencies.organizationId, visible)),
    db
      .select({ id: s.durationPackages.id, publicId: s.durationPackages.id, weeks: s.durationPackages.weeks })
      .from(s.durationPackages)
      .where(scopedOrgOrShared(s.durationPackages.organizationId, visible))
      .orderBy(asc(s.durationPackages.weeks)),
    db
      .select({ id: s.mealSizes.id, publicId: s.mealSizes.id, name: s.mealSizes.name, custom: s.mealSizes.custom, foodCategory: s.plans.foodCategory })
      .from(s.mealSizes)
      .leftJoin(s.plans, eq(s.plans.id, s.mealSizes.planId))
      .where(scopedOrgOrShared(s.mealSizes.organizationId, visible))
      .orderBy(asc(s.mealSizes.name)),
    db
      .select({ id: s.deliveryStrategies.id, publicId: s.deliveryStrategies.id, name: s.deliveryStrategies.name, group: s.deliveryStrategyGroups.name })
      .from(s.deliveryStrategies)
      .leftJoin(s.deliveryStrategyGroups, eq(s.deliveryStrategyGroups.id, s.deliveryStrategies.groupId))
      .where(scopedOrgOrShared(s.deliveryStrategies.organizationId, visible))
      .orderBy(asc(s.deliveryStrategyGroups.name), asc(s.deliveryStrategies.name)),
    db
      .select()
      .from(s.discounts)
      .where(scopedOrgOrShared(s.discounts.organizationId, visible))
      .orderBy(asc(s.discounts.kind), desc(s.discounts.createdAt)),
    foodCategoryRef(db),
  ]);

  const publicById = new Map<string, string>([
    ...freqs.map((t) => [`delivery:${t.id}`, t.publicId] as const),
    ...durs.map((t) => [`duration:${t.id}`, t.publicId] as const),
    ...sizes.map((t) => [`meal_size:${t.id}`, t.publicId] as const),
    ...strategyRows.map((t) => [`waiver_strategy:${t.id}`, t.publicId] as const),
  ]);
  const dtos: DiscountDto[] = dRows.map((d) => ({
    publicId: d.id,
    name: d.name,
    kind: d.kind,
    targetPublicId: d.targetId == null ? null : (publicById.get(`${d.kind}:${d.targetId}`) ?? null),
    percent: Number(d.percent),
    amount: d.amount == null ? null : Number(d.amount),
    minWeeks: d.minWeeks,
    minEatingDays: d.minEatingDays,
    minTiffins: d.minTiffins,
    foodCategory: d.foodCategory,
    startsAt: d.startsAt == null ? "" : zonedDateIso(Number(d.startsAt), timezone),
    endsAt: d.endsAt == null ? "" : zonedDateIso(Number(d.endsAt), timezone),
    active: d.active,
    startsAtMs: d.startsAt == null ? null : Number(d.startsAt),
    endsAtMs: d.endsAt == null ? null : Number(d.endsAt),
  }));
  const strategies = strategyRows.map((st) => ({ publicId: st.publicId, name: st.group ? `${st.group} · ${st.name}` : st.name }));
  const categories: FoodCategoryOption[] = categoryRows.map((c) => ({
    key: c.key,
    name: c.name,
    unit: TEMPLATES[c.template].unit,
    ordering: TEMPLATES[c.template].ordering,
    active: c.active,
  }));
  return {
    freqs: freqs.map(({ publicId, name, foodCategory }) => ({ publicId, name, foodCategory })),
    durs: durs.map(({ publicId, weeks }) => ({ publicId, weeks })),
    sizes: sizes.filter((sz) => !sz.custom).map(({ publicId, name, foodCategory }) => ({ publicId, name, foodCategory: foodCategory ?? "tiffin" })),
    strategies,
    dtos,
    categories,
  };
}

export async function discountsPageData(
  db: Db,
  visible: Visible,
  showCoupons: boolean,
  settings: { currency: string; timezone: string; maxDiscountPct: number },
  now = Date.now(),
) {
  if (noVisibleOrgs(visible)) {
    return {
      maxDiscountPct: settings.maxDiscountPct,
      now,
      rows: [],
      options: { frequencies: [], durations: [], mealSizes: [], foodCategories: [] },
      moreCoupons: false,
      waivers: [],
      strategies: [],
      categories: [],
    };
  }
  const [{ freqs, durs, sizes, strategies, dtos, categories }, cRows] = await Promise.all([
    loadDiscountDataD1(db, visible, settings.timezone),
    !showCoupons
      ? Promise.resolve([])
      : db
          .select({
            publicId: s.coupons.id,
            code: s.coupons.code,
            kind: s.coupons.kind,
            valuePct: s.coupons.valuePct,
            valueAmount: s.coupons.valueAmount,
            active: s.coupons.active,
            startsAt: s.coupons.startsAt,
            expiresAt: s.coupons.expiresAt,
          })
          .from(s.coupons)
          .where(
            and(
              eq(s.coupons.active, true),
              notInArray(s.coupons.kind, ["rep_daily", "rep_code"]),
              scopedOrgOrShared(s.coupons.organizationId, visible),
            ),
          )
          .orderBy(desc(s.coupons.createdAt))
          .limit(COUPON_LIMIT + 1),
  ]);

  const rows = buildRows({
    currency: settings.currency,
    discounts: dtos,
    frequencies: freqs,
    durations: durs,
    mealSizes: sizes,
    categories,
    coupons: cRows.slice(0, COUPON_LIMIT),
    now,
  });

  return {
    maxDiscountPct: settings.maxDiscountPct,
    now,
    rows,
    options: { frequencies: freqs, durations: durs, mealSizes: sizes, foodCategories: categories },
    moreCoupons: cRows.length > COUPON_LIMIT,
    waivers: dtos.filter((d) => d.kind.startsWith("waiver_")),
    strategies,
    categories,
  };
}

export async function swapRulesPageData(db: Db, visible: Visible) {
  if (noVisibleOrgs(visible)) {
    return { categoryOptions: [], categoryTu: [], planOptions: [], mealSizeOptions: [], plansByCategoryKey: {}, pairs: [] };
  }
  const [pairs, categories, plansByKey, planRows, sizeRows] = await Promise.all([
    listSwapPairs(db),
    enabledCategories(db),
    plansByCategoryKey(db),
    db
      .select({ publicId: s.plans.id, name: s.plans.name })
      .from(s.plans)
      .where(scopedOrgOrShared(s.plans.organizationId, visible)),
    db
      .select({ id: s.mealSizes.id, name: s.mealSizes.name, planId: s.plans.id })
      .from(s.mealSizes)
      .innerJoin(s.plans, eq(s.mealSizes.planId, s.plans.id))
      .where(and(eq(s.mealSizes.active, true), eq(s.mealSizes.custom, false), scopedOrgOrShared(s.mealSizes.organizationId, visible)))
      .orderBy(asc(s.mealSizes.name)),
  ]);

  const categoryOptions = categories.map((c) => ({ key: c.key, label: c.label }));
  const categoryTu: AdminTuCategory[] = categories.map((c) => ({
    key: c.key,
    label: c.label,
    tuUnitType: c.tuUnitType,
    tuUnitSize: Number(c.tuUnitSize),
    tuUnitLabel: c.tuUnitLabel,
  }));
  const planOptions = planRows.map((p) => ({ value: p.publicId, label: p.name }));
  const visiblePlanIds = new Set(planRows.map((p) => p.publicId));
  const filteredByKey = Object.fromEntries(
    [...plansByKey.entries()].map(([k, ids]) => [k, ids.filter((id) => visiblePlanIds.has(id))]),
  );
  const rows: SwapPairRow[] = pairs
    .filter((p) => p.planId == null || visiblePlanIds.has(p.planId))
    .map((p) => ({
      id: p.id,
      fromCategory: p.fromKey,
      fromLabel: p.fromLabel,
      toCategory: p.toKey,
      toLabel: p.toLabel,
      planId: p.planId,
      planName: p.planName,
      exchangeOverrides: p.exchangeOverrides,
      naturalFallback: p.naturalFallback,
      receivesMissing: p.receivesMissing,
      mealSizeId: p.mealSizeId,
      mealSizeName: p.mealSizeName,
    }));

  return { categoryOptions, categoryTu, planOptions, mealSizeOptions: sizeRows, plansByCategoryKey: filteredByKey, pairs: rows };
}

type BuilderConditionD1 = {
  field: MealRuleField;
  operator: MealRuleOperator;
  values: { publicId: string; label: string }[];
  valueKeys: string[];
  valueText: string | null;
};

type BuilderRuleD1 = {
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
  conditions: BuilderConditionD1[];
};

function toDraft(r: BuilderRuleD1): Draft {
  return {
    publicId: r.publicId,
    name: r.name ?? "",
    description: r.description ?? "",
    scopePlanPublicId: r.scopePlanPublicId ?? ANY,
    scopeMealSizePublicId: r.scopeMealSizePublicId ?? ANY,
    matchMode: r.matchMode,
    action: r.action,
    actionValue: String(r.actionValue ?? 1),
    enabled: r.enabled,
    conditions: r.conditions.map((c) => ({
      field: c.field,
      operator: c.operator,
      valuePublicIds: c.values.map((v) => v.publicId).filter(Boolean),
      valueKeys: c.valueKeys,
      valueText: c.valueText ?? "",
    })),
  };
}

function scopeLabel(r: BuilderRuleD1): string {
  return [r.scopePlanName ?? "Any plan", r.scopeMealSizeName ?? "Any meal size"].join(" · ");
}

async function listBuilderRulesD1(db: Db, visible: Visible): Promise<BuilderRuleD1[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db
    .select()
    .from(s.mealRules)
    .where(scopedOrgOrShared(s.mealRules.organizationId, visible))
    .orderBy(desc(s.mealRules.priority), asc(s.mealRules.id));
  if (!rows.length) return [];

  const ruleIdsJson = JSON.stringify(rows.map((r) => r.id));
  const conds = await db
    .select()
    .from(s.mealRuleConditions)
    .where(sql`${s.mealRuleConditions.ruleId} in (select value from json_each(${ruleIdsJson}))`)
    .orderBy(asc(s.mealRuleConditions.id));

  const planIds = new Set<string>();
  const dishIds = new Set<string>();
  for (const c of conds) {
    for (const id of c.valueIds ?? []) (c.field === "dish_plan" ? planIds : dishIds).add(String(id));
  }
  for (const r of rows) if (r.scopePlanId) planIds.add(r.scopePlanId);

  const [planRows, dishRows, sizeRows] = await Promise.all([
    planIds.size
      ? db
          .select({ id: s.plans.id, name: s.plans.name })
          .from(s.plans)
          .where(sql`${s.plans.id} in (select value from json_each(${JSON.stringify([...planIds])}))`)
      : Promise.resolve([]),
    dishIds.size
      ? db
          .select({ id: s.dishes.id, name: s.dishes.name })
          .from(s.dishes)
          .where(sql`${s.dishes.id} in (select value from json_each(${JSON.stringify([...dishIds])}))`)
      : Promise.resolve([]),
    db.select({ id: s.mealSizes.id, name: s.mealSizes.name }).from(s.mealSizes),
  ]);
  const planById = new Map(planRows.map((r) => [r.id, r]));
  const dishById = new Map(dishRows.map((r) => [r.id, r]));
  const sizeById = new Map(sizeRows.map((r) => [r.id, r]));

  const byRule = new Map<string, BuilderConditionD1[]>();
  for (const c of conds) {
    if (!c.ruleId) continue;
    const resolved = (c.valueIds ?? []).map((id) => {
      const hit = c.field === "dish_plan" ? planById.get(id) : dishById.get(id);
      return hit ? { publicId: hit.id, label: hit.name } : { publicId: "", label: "(deleted)" };
    });
    byRule.set(c.ruleId, [
      ...(byRule.get(c.ruleId) ?? []),
      {
        field: c.field,
        operator: c.operator,
        values: resolved,
        valueKeys: c.valueKeys ?? [],
        valueText: c.valueText,
      },
    ]);
  }

  return rows.map((r) => ({
    publicId: r.id,
    name: r.name,
    description: r.description,
    scopePlanPublicId: r.scopePlanId ? (planById.get(r.scopePlanId)?.id ?? null) : null,
    scopePlanName: r.scopePlanId ? (planById.get(r.scopePlanId)?.name ?? null) : null,
    scopeMealSizePublicId: r.scopeMealSizeId ? (sizeById.get(r.scopeMealSizeId)?.id ?? null) : null,
    scopeMealSizeName: r.scopeMealSizeId ? (sizeById.get(r.scopeMealSizeId)?.name ?? null) : null,
    matchMode: r.matchMode,
    action: r.action,
    actionValue: r.actionValue,
    enabled: r.enabled,
    conditions: byRule.get(r.id) ?? [],
  }));
}

export async function mealRulesPageData(db: Db, visible: Visible) {
  if (noVisibleOrgs(visible)) {
    return { rules: [], dishes: [], diets: [], categories: [], mealSizes: [], plans: [] };
  }
  const [rules, categories, planRows, dishRows, sizeRows] = await Promise.all([
    listBuilderRulesD1(db, visible),
    enabledCategories(db),
    db
      .select({ publicId: s.plans.id, name: s.plans.name })
      .from(s.plans)
      .where(and(eq(s.plans.active, true), scopedOrgOrShared(s.plans.organizationId, visible)))
      .orderBy(asc(s.plans.name)),
    db
      .select({ publicId: s.dishes.id, name: s.dishes.name })
      .from(s.dishes)
      .where(scopedOrgOrShared(s.dishes.organizationId, visible))
      .orderBy(asc(s.dishes.name)),
    db
      .select({ publicId: s.mealSizes.id, name: s.mealSizes.name })
      .from(s.mealSizes)
      .where(and(eq(s.mealSizes.custom, false), scopedOrgOrShared(s.mealSizes.organizationId, visible)))
      .orderBy(asc(s.mealSizes.name)),
  ]);

  const labels: RuleLabels = {
    category: Object.fromEntries(categories.map((c) => [c.key, c.label])),
    plan: {},
    dish: {},
  };

  const listRules: ListRule[] = rules.map((r) => ({
    publicId: r.publicId,
    name: r.name,
    sentence: r.description?.trim()
      ? r.description.trim()
      : generateDescription(
          {
            publicId: r.publicId,
            matchMode: r.matchMode,
            action: r.action,
            actionValue: r.actionValue,
            priority: 0,
            conditions: r.conditions.map((c) => ({
              field: c.field,
              operator: c.operator,
              valueKeys: c.valueKeys,
              valueText: c.valueText,
              displayValues: c.values.map((v) => v.label),
            })),
          },
          labels,
        ),
    scopeLabel: scopeLabel(r),
    enabled: r.enabled,
    draft: toDraft(r),
  }));

  return {
    rules: listRules,
    dishes: dishRows.map((d) => ({ publicId: d.publicId, label: d.name })),
    diets: planRows.map((p) => ({ publicId: p.publicId, label: p.name })),
    categories: categories.map((c) => ({ key: c.key, label: c.label })),
    mealSizes: sizeRows.map((m) => ({ publicId: m.publicId, label: m.name })),
    plans: planRows.map((p) => ({ publicId: p.publicId, label: p.name })),
  };
}

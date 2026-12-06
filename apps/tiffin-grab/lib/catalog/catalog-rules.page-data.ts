import { and, asc, desc, eq, notInArray } from "drizzle-orm";
import type { AdminTuCategory } from "@/app/(dashboard)/dashboard/catalog/admin-tu-hints";
import { buildRows } from "@/app/(dashboard)/dashboard/catalog/discounts/build-rows";
import { loadDiscountData } from "@/app/(dashboard)/dashboard/catalog/discounts/load";
import { ANY, type Draft } from "@/app/(dashboard)/dashboard/catalog/meal-rules/rule-builder";
import type { ListRule } from "@/app/(dashboard)/dashboard/catalog/meal-rules/rules-list";
import type { SwapPairRow } from "@/app/(dashboard)/dashboard/catalog/swaps/swap-rule-grid";
import { db } from "@/db/client";
import { coupons, dishes, mealSizes, plans } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { requestNow } from "@/lib/dates/request-now";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { generateDescription, type RuleLabels } from "@/lib/menu/meal-rule-text";
import { mealRulesService, type BuilderRule } from "@/lib/menu/meal-rules.service";
import { getAppSettings } from "@/lib/settings";

// The catalog's bespoke pages, shared by both apps. The page guard (catalog:read) stays in each app.
const COUPON_LIMIT = 25;

export async function tiffinsPerWeekPageData() {
  const s = await getAppSettings();
  return { min: s.minTiffinsPerWeek, max: s.maxTiffinsPerWeek };
}

export async function discountsPageData() {
  const showCoupons = await can({ discount: ["read"] });
  const now = requestNow();
  const [{ freqs, durs, sizes, strategies, dtos, categories }, cRows] = await Promise.all([
    loadDiscountData(),
    // Coupon codes need discount:read, as on the coupon pages.
    !showCoupons ? [] : db.select({ publicId: coupons.publicId, code: coupons.code, kind: coupons.kind, valuePct: coupons.valuePct, valueAmount: coupons.valueAmount, active: coupons.active, startsAt: coupons.startsAt, expiresAt: coupons.expiresAt })
      .from(coupons).where(and(eq(coupons.active, true), notInArray(coupons.kind, ["rep_daily", "rep_code"]))).orderBy(desc(coupons.createdAt)).limit(COUPON_LIMIT + 1),
  ]);
  const { currency, maxDiscountPct } = await getAppSettings();
  const rows = buildRows({
    currency,
    discounts: dtos,
    frequencies: freqs,
    durations: durs,
    mealSizes: sizes,
    categories,
    coupons: cRows.slice(0, COUPON_LIMIT),
    now,
  });
  return {
    maxDiscountPct,
    now,
    rows,
    options: { frequencies: freqs, durations: durs, mealSizes: sizes, foodCategories: categories },
    moreCoupons: cRows.length > COUPON_LIMIT,
    waivers: dtos.filter((d) => d.kind.startsWith("waiver_")),
    strategies,
    categories,
  };
}

export async function swapRulesPageData() {
  const [pairs, categories, plansByCategoryKey, planRows, sizeRows] = await Promise.all([
    dishCategoriesService.listSwapPairs(),
    dishCategoriesService.enabledCategories(),
    dishCategoriesService.plansByCategoryKey(),
    db.select({ publicId: plans.publicId, name: plans.name }).from(plans),
    db
      .select({ id: mealSizes.publicId, name: mealSizes.name, planId: plans.publicId })
      .from(mealSizes)
      .innerJoin(plans, eq(mealSizes.planId, plans.id))
      .where(and(eq(mealSizes.active, true), eq(mealSizes.custom, false)))
      .orderBy(mealSizes.name),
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
  const rows: SwapPairRow[] = pairs.map((p) => ({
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

  return { categoryOptions, categoryTu, planOptions, mealSizeOptions: sizeRows, plansByCategoryKey: Object.fromEntries(plansByCategoryKey), pairs: rows };
}

/** Round-trips a stored rule back into the builder's draft shape. */
function toDraft(r: BuilderRule): Draft {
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

function scopeLabel(r: BuilderRule): string {
  const parts = [r.scopePlanName ?? "Any plan", r.scopeMealSizeName ?? "Any meal size"];
  return parts.join(" · ");
}

export async function mealRulesPageData() {
  const [rules, categories, planRows, dishRows, sizeRows] = await Promise.all([
    mealRulesService.listBuilderRules(),
    dishCategoriesService.enabledCategories(),
    db.select({ publicId: plans.publicId, name: plans.name }).from(plans).where(eq(plans.active, true)).orderBy(asc(plans.name)),
    db.select({ publicId: dishes.publicId, name: dishes.name }).from(dishes).orderBy(asc(dishes.name)),
    db.select({ publicId: mealSizes.publicId, name: mealSizes.name }).from(mealSizes).where(eq(mealSizes.custom, false)).orderBy(asc(mealSizes.name)),
  ]);

  // Same generator the customer sees, so an admin previews the real sentence
  // rather than a second description that could drift from it.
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

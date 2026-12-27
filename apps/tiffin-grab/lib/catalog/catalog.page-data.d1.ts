import type { DiscountCtx } from "@/app/(dashboard)/dashboard/catalog/[resource]/resource-editor";
import { columnResolver, conditionToSql, type FilterResolver } from "@foundry/database";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import { and, asc, eq, getTableColumns, inArray, isNull, or, sql, type Column as DrizzleColumn, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { loadDiscountDataD1 } from "@/lib/catalog/catalog-rules.page-data.d1";
import { catalogFacets } from "@/lib/catalog/catalog-facets";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { withDefaultStyle } from "@/lib/catalog/meal-styles";
import { RESOURCE_HOOKS_D1, type CatalogLoadCtx } from "@/lib/catalog/resource-hooks.d1";
import { RESOURCES, STATUS_SORT_KEY, WEEKDAY_LABELS, sortableColumns, type ResourceDef } from "@/lib/catalog/resource-config";
import { templateOf, weeklyLimits } from "@/lib/catalog/templates";
import { orderDeliveryDays, WEEK_DAYS, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { enabledCategories } from "@/lib/menu/dish-categories.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import type { TrialSettings } from "@/lib/trial/schedule";

type Wire = string | number | boolean | null | Wire[] | { [key: string]: Wire };
export type CatalogWireRow = { publicId: string; [key: string]: Wire };

const scopedTo = (column: DrizzleColumn, orgId: string | null | undefined): SQL | undefined =>
  orgId ? or(isNull(column), eq(column, orgId)) : undefined;

const visibleOrShared = (column: DrizzleColumn | undefined, visible: Visible): SQL | undefined => {
  if (!column) return undefined;
  if (visible === "all") return undefined;
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  return or(isNull(column), inArray(column, visible));
};

export async function catalogResourcePageData(
  db: Db,
  visible: Visible,
  resource: string,
  sp: Record<string, string | undefined>,
  settings: { timezone: string; currency: string },
) {
  const def: ResourceDef | undefined = RESOURCES[resource];
  const hooks = RESOURCE_HOOKS_D1[resource];
  if (!def || !hooks) return null;
  const { table } = hooks;

  const allowed = sortableColumns(def);
  const sort = parseSort(sp, allowed, { column: allowed[0]!, dir: "asc" });
  if (noVisibleOrgs(visible)) {
    return { resource, discountCtx: undefined, rows: [] as CatalogWireRow[], dynamicOptions: {}, sort, extras: {}, total: 0, page: 0, size: 20 };
  }

  const needsCategories = def.fields.some((f) => f.optionsSource === "categories");
  const needsPlans = def.fields.some((f) => f.optionsSource === "plans" || f.optionsSource === "diet-plans") || hooks.needsPlans;
  const needsFoodCategories = def.fields.some((f) => f.optionsSource === "food-categories" || f.optionsSource === "diet-plans");
  const needsMealStyles = def.fields.some((f) => f.optionsSource === "meal-styles");
  const needsTargets = def.fields.some((f) => f.optionsSource === "discount-targets");

  const [categoryRows, allPlanRows, targetRows, foodCategoryRows, mealStyleRows] = await Promise.all([
    needsCategories ? enabledCategories(db) : Promise.resolve([]),
    needsPlans
      ? db
          .select({ id: s.plans.id, publicId: s.plans.id, name: s.plans.name, active: s.plans.active, foodCategory: s.plans.foodCategory })
          .from(s.plans)
          .where(visibleOrShared(s.plans.organizationId, visible))
      : Promise.resolve([]),
    needsTargets
      ? Promise.all([
          db
            .select({ id: s.deliveryFrequencies.id, publicId: s.deliveryFrequencies.id, name: s.deliveryFrequencies.name })
            .from(s.deliveryFrequencies)
            .where(visibleOrShared(s.deliveryFrequencies.organizationId, visible)),
          db
            .select({ id: s.durationPackages.id, publicId: s.durationPackages.id, weeks: s.durationPackages.weeks })
            .from(s.durationPackages)
            .where(visibleOrShared(s.durationPackages.organizationId, visible))
            .orderBy(asc(s.durationPackages.weeks)),
          db
            .select({ publicId: s.mealSizes.id, name: s.mealSizes.name })
            .from(s.mealSizes)
            .where(and(RESOURCE_HOOKS_D1["meal-sizes"]!.scope, visibleOrShared(s.mealSizes.organizationId, visible)))
            .orderBy(asc(s.mealSizes.name)),
        ])
      : Promise.resolve(null),
    needsFoodCategories ? foodCategoryRef(db) : Promise.resolve([]),
    needsMealStyles
      ? db
          .select({ key: s.mealStyles.key, name: s.mealStyles.name, active: s.mealStyles.active })
          .from(s.mealStyles)
          .where(visibleOrShared(s.mealStyles.organizationId, visible))
          .orderBy(asc(s.mealStyles.sortOrder), asc(s.mealStyles.id))
      : Promise.resolve([]),
  ]);

  const planRows = allPlanRows.filter((p) => p.active);
  const dynamicOptions: Record<string, { value: string; label: string }[]> = {};
  for (const f of def.fields) {
    if (f.optionsSource === "categories") {
      dynamicOptions[f.key] = categoryRows.map((c) => ({ value: c.key, label: c.label }));
    } else if (f.optionsSource === "weekdays") {
      dynamicOptions[f.key] = WEEK_DAYS.map((d) => ({ value: d, label: WEEKDAY_LABELS[d]! }));
    } else if (f.optionsSource === "food-categories") {
      dynamicOptions[f.key] = foodCategoryRows.map((c) => ({ value: c.key, label: c.active ? c.name : `${c.name} (off)` }));
    } else if (f.optionsSource === "meal-styles") {
      dynamicOptions[f.key] = withDefaultStyle(mealStyleRows).map((x) => ({ value: x.key, label: x.active ? x.name : `${x.name} (off)` }));
    } else if (f.optionsSource === "diet-plans") {
      const byDays = new Set(foodCategoryRows.filter((c) => templateOf(c).ordering === "days").map((c) => c.key));
      dynamicOptions[f.key] = planRows.filter((p) => byDays.has(p.foodCategory)).map((p) => ({ value: p.publicId, label: p.name }));
    } else if (f.optionsSource === "plans") {
      dynamicOptions[f.key] = planRows.map((p) => ({ value: p.publicId, label: p.name }));
    } else if (f.optionsSource === "discount-targets" && targetRows) {
      dynamicOptions[f.key] = [
        { value: "all", label: "All" },
        ...targetRows[0].map((t) => ({ value: t.publicId, label: t.name, group: "delivery" })),
        ...targetRows[1].map((t) => ({ value: t.publicId, label: `${t.weeks} weeks`, group: "duration" })),
        ...targetRows[2].map((t) => ({ value: t.publicId, label: t.name, group: "meal_size" })),
      ] as { value: string; label: string }[];
    }
  }

  const ctx: CatalogLoadCtx = { categoryRows, allPlanRows, planRows, targetRows };
  const extras = (await hooks.extras?.(db, ctx)) ?? {};
  if (def.fields.some((f) => f.derivedFrom)) extras.planFoodCategory = Object.fromEntries(allPlanRows.map((p) => [p.publicId, p.foodCategory]));

  const statusField = def.statusField ?? "active";
  const columns = getTableColumns(table) as Record<string, DrizzleColumn>;
  const sortCol = columns[sort.column === STATUS_SORT_KEY ? statusField : sort.column] ?? columns.id!;
  const orderBy = pageOrderD1(sort.dir, sortCol, columns.id!);

  const { condition, page } = parseFilterState(catalogFacets(def, dynamicOptions), sp);
  const baseResolver = columnResolver(columns as Record<string, SQLiteColumn>, "sqlite");
  const resolver: FilterResolver = (f) => {
    if (f.field === "status") {
      const vals = (Array.isArray(f.value) ? f.value : [f.value]) as string[];
      if (vals.length !== 1) return undefined;
      return eq(columns[statusField]!, vals[0] === "active");
    }
    const own = hooks.filter?.(f, columns);
    if (own) return own.sql;
    if (f.field === "planId" && columns.planId) {
      const wanted = new Set((Array.isArray(f.value) ? f.value : [f.value]) as string[]);
      const ids = allPlanRows.filter((p) => wanted.has(p.publicId)).map((p) => p.id);
      return ids.length ? inArray(columns.planId, ids) : sql`1 = 0`;
    }
    return baseResolver(f);
  };

  const where = and(conditionToSql(condition, resolver), hooks.scope, visibleOrShared(columns.organizationId, visible));
  const [[{ count: total }], raw] = await Promise.all([
    db.select({ count: sql<number>`cast(count(*) as integer)` }).from(table).where(where),
    db
      .select()
      .from(table)
      .where(where)
      .orderBy(...orderBy)
      .limit(page.size)
      .offset(pageOffset(page.page, page.size)) as Promise<Record<string, unknown>[]>,
  ]);

  const rows = raw.map((r) => {
    const dto: Record<string, unknown> & { publicId: string } = {
      publicId: r.id as string,
      active: r[statusField],
    };
    for (const f of def.fields) dto[f.key] = r[f.key];
    return dto;
  });

  await hooks.hydrate?.(db, rows, raw, ctx, settings.timezone);

  let discountCtx: DiscountCtx | undefined;
  const discountKind = def.discountKind;
  if (discountKind) {
    const { freqs, durs, sizes, dtos, categories } = await loadDiscountDataD1(db, visible, settings.timezone);
    const byTarget: DiscountCtx["byTarget"] = {};
    for (const d of dtos) if (d.kind === discountKind && d.targetPublicId && !byTarget[d.targetPublicId]) byTarget[d.targetPublicId] = d;
    discountCtx = { kind: discountKind, options: { frequencies: freqs, durations: durs, mealSizes: sizes, foodCategories: categories }, byTarget };
  }

  return { resource, discountCtx, rows: rows as unknown as CatalogWireRow[], dynamicOptions, sort, extras, total, page: page.page, size: page.size };
}

const OFF: TrialSettings = { frequencyKey: null, weekdays: [], maxDays: null, minUnits: null };
const frequencyDays = (f: { key: string; weekdays: string[] | null }) =>
  orderDeliveryDays({ frequencyKey: f.key, weekdays: f.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });

async function getTrialSettingsD1(db: Db, orgId: string | null | undefined, foodCategory: string): Promise<TrialSettings> {
  const [row] = await db
    .select({
      maxDays: s.trialSettings.maxDays,
      minUnits: s.trialSettings.minUnits,
      key: s.deliveryFrequencies.key,
      weekdays: s.deliveryFrequencies.weekdays,
      active: s.deliveryFrequencies.active,
    })
    .from(s.trialSettings)
    .leftJoin(s.deliveryFrequencies, eq(s.deliveryFrequencies.id, s.trialSettings.deliveryFrequencyId))
    .where(and(eq(s.trialSettings.foodCategory, foodCategory), scopedTo(s.trialSettings.organizationId, orgId)))
    .orderBy(asc(sql`${s.trialSettings.organizationId} is null`))
    .limit(1);
  if (!row?.key || !row.active || row.maxDays == null) return OFF;
  return { frequencyKey: row.key, weekdays: frequencyDays({ key: row.key, weekdays: row.weekdays }), maxDays: row.maxDays, minUnits: row.minUnits };
}

export async function trialSettingsPageData(
  db: Db,
  visible: Visible,
  orgId: string | null,
  settings: { minTiffinsPerWeek: number; maxTiffinsPerWeek: number },
) {
  if (noVisibleOrgs(visible)) return { forms: [] };
  if (orgId != null && visible !== "all" && !visible.includes(orgId)) return { forms: [] };
  if (orgId == null && visible !== "all") return { forms: [] };

  const [categories, options] = await Promise.all([
    foodCategoryRef(db),
    db
      .select({ key: s.deliveryFrequencies.key, name: s.deliveryFrequencies.name, weekdays: s.deliveryFrequencies.weekdays, foodCategory: s.deliveryFrequencies.foodCategory })
      .from(s.deliveryFrequencies)
      .where(and(eq(s.deliveryFrequencies.active, true), isNull(s.deliveryFrequencies.mealStyle), scopedTo(s.deliveryFrequencies.organizationId, orgId)))
      .orderBy(asc(s.deliveryFrequencies.id)),
  ]);
  const forms = await Promise.all(
    categories.map(async (c) => {
      const template = templateOf(c);
      const frequencies = options
        .filter((f) => f.foodCategory === c.key)
        .map((f) => ({
          key: f.key,
          name: f.name,
          weekdays: frequencyDays({ key: f.key, weekdays: f.weekdays }),
        }));
      return {
        category: { key: c.key, name: c.name, active: c.active, unit: template.unit, ordering: template.ordering, weeklyMax: weeklyLimits(c, template, settings).max },
        value: await getTrialSettingsD1(db, orgId, c.key),
        frequencies,
      };
    }),
  );
  return { forms };
}

import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { and, asc, eq, getTableColumns, inArray, sql, type Column as DrizzleColumn } from "drizzle-orm";
import { pageOrder } from "@foundry/database";
import { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { deliveryFrequencies, durationPackages, mealSizes, plans } from "@/db/schema";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { columnResolver, conditionToSql, type FilterResolver } from "@foundry/database";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import { RESOURCE_HOOKS, type CatalogLoadCtx } from "@/lib/catalog/resource-hooks";
import { RESOURCES, STATUS_SORT_KEY, WEEKDAY_LABELS, sortableColumns, type ResourceDef } from "@/lib/catalog/resource-config";
import type { DiscountCtx } from "@/app/(dashboard)/dashboard/catalog/[resource]/resource-editor";
import { loadDiscountData } from "@/app/(dashboard)/dashboard/catalog/discounts/load";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { catalogFacets } from "./catalog-facets";
import { scopedTo } from "./load";
import { getAppSettings } from "@/lib/settings";
import { TEMPLATES, weeklyLimits } from "@/lib/catalog/templates";

// The Catalog pages' data, shared by both apps. The page guard (catalog:read) stays in each app.
// No ResourceDef leaves here (it holds functions and icons): the browser reads RESOURCES[resource] itself.

/** A column value as it crosses the wire; the page-data test proves each resource's rows are plain JSON. */
type Wire = string | number | boolean | null | Wire[] | { [key: string]: Wire };
export type CatalogWireRow = { publicId: string; [key: string]: Wire };

/** One resource's page of rows, or null for a resource that does not exist. */
export async function catalogResourcePageData(resource: string, sp: Record<string, string | undefined>) {
  const def: ResourceDef | undefined = RESOURCES[resource];
  const hooks = RESOURCE_HOOKS[resource];
  if (!def || !hooks) return null;
  const { table } = hooks;

  const needsCategories = def.fields.some((f) => f.optionsSource === "categories");
  // "plans" is needed either for a dynamicOptions field or for a resource's editor
  // extras — fetched once and shared between both, instead of once per consumer.
  const needsPlans = def.fields.some((f) => f.optionsSource === "plans") || hooks.needsPlans;
  // meal-sizes also needs every plan (active or not) to resolve a row's planId
  // FK to a publicId below — fetch the superset once and derive the
  // active-only dropdown options from it, rather than two separate queries.
  const needsFoodCategories = def.fields.some((f) => f.optionsSource === "food-categories");
  const needsTargets = def.fields.some((f) => f.optionsSource === "discount-targets");
  const [categoryRows, allPlanRows, targetRows, foodCategoryRows] = await Promise.all([
    needsCategories ? dishCategoriesService.enabledCategories() : Promise.resolve([]),
    // Dropdown value is the plan publicId — the same identifier the meal-size
    // service resolves back to plans.id on write.
    needsPlans
      ? db.select({ id: plans.id, publicId: plans.publicId, name: plans.name, active: plans.active, foodCategory: plans.foodCategory }).from(plans)
      : Promise.resolve([]),
    needsTargets
      ? Promise.all([
          db.select({ id: deliveryFrequencies.id, publicId: deliveryFrequencies.publicId, name: deliveryFrequencies.name }).from(deliveryFrequencies),
          db.select({ id: durationPackages.id, publicId: durationPackages.publicId, weeks: durationPackages.weeks }).from(durationPackages).orderBy(asc(durationPackages.weeks)),
          db.select({ publicId: mealSizes.publicId, name: mealSizes.name }).from(mealSizes).where(RESOURCE_HOOKS["meal-sizes"].scope).orderBy(asc(mealSizes.name)),
        ])
      : Promise.resolve(null),
    needsFoodCategories ? foodCategoryRef({ fresh: true }) : Promise.resolve([]),
  ]);
  const planRows = allPlanRows.filter((p) => p.active);
  const dynamicOptions: Record<string, { value: string; label: string }[]> = {};
  for (const f of def.fields) {
    if (f.optionsSource === "categories") {
      dynamicOptions[f.key] = categoryRows.map((c) => ({ value: c.key, label: c.label }));
    } else if (f.optionsSource === "weekdays") {
      dynamicOptions[f.key] = WEEK_DAYS.map((d) => ({ value: d, label: WEEKDAY_LABELS[d] }));
    } else if (f.optionsSource === "food-categories") {
      dynamicOptions[f.key] = foodCategoryRows.map((c) => ({ value: c.key, label: c.active ? c.name : `${c.name} (off)` }));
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
  const extras = (await hooks.extras?.(ctx)) ?? {};
  if (def.fields.some((f) => f.derivedFrom)) extras.planFoodCategory = Object.fromEntries(allPlanRows.map((p) => [p.publicId, p.foodCategory]));

  const allowed = sortableColumns(def);
  const sort = parseSort(sp, allowed, { column: allowed[0], dir: "asc" });

  const statusField = def.statusField ?? "active";
  const columns = getTableColumns(table) as Record<string, DrizzleColumn>;
  const sortCol = columns[sort.column === STATUS_SORT_KEY ? statusField : sort.column];
  const orderBy = pageOrder(sort.dir, sortCol, columns.id);

  const { condition, page } = parseFilterState(catalogFacets(def, dynamicOptions), sp);

  // Resolver over this resource's own columns, with two cases the generic map
  // can't express: `status` is whichever column this table uses for retire/
  // restore, and dish-categories' plan membership lives in a join table, so it
  // filters by existence rather than by a column on the row. Dishes has a direct
  // planId FK now, so its planId filter falls through to baseResolver.
  const baseResolver = columnResolver(columns as Record<string, PgColumn>);
  const resolver: FilterResolver = (f) => {
    if (f.field === "status") {
      const vals = (Array.isArray(f.value) ? f.value : [f.value]) as string[];
      if (vals.length !== 1) return undefined; // both or neither → no constraint
      return eq(columns[statusField], vals[0] === "active");
    }
    const own = hooks.filter?.(f, columns);
    if (own) return own.sql;
    // The facet carries plan publicIds but planId is a bigint FK: comparing them made Postgres throw.
    if (f.field === "planId" && columns.planId) {
      const wanted = new Set((Array.isArray(f.value) ? f.value : [f.value]) as string[]);
      const ids = allPlanRows.filter((p) => wanted.has(p.publicId)).map((p) => p.id);
      return ids.length ? inArray(columns.planId, ids) : sql`false`;
    }
    return baseResolver(f);
  };

  const where = and(conditionToSql(condition, resolver), hooks.scope);
  const [[{ count: total }], raw] = await Promise.all([
    db.select({ count: sql<number>`cast(count(*) as int)` }).from(table).where(where),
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
      publicId: r.publicId as string,
      // Normalize the resource's status column onto `active` so the editor's
      // retire/restore UI works uniformly (dish_categories uses `enabled`).
      active: r[statusField],
    };
    for (const f of def.fields) dto[f.key] = r[f.key];
    return dto;
  });

  await hooks.hydrate?.(rows, raw, ctx);

  let discountCtx: DiscountCtx | undefined;
  const discountKind = def.discountKind;
  if (discountKind) {
    const { freqs, durs, sizes, dtos, categories } = await loadDiscountData();
    const kind = discountKind;
    const byTarget: DiscountCtx["byTarget"] = {};
    for (const d of dtos) if (d.kind === kind && d.targetPublicId && !byTarget[d.targetPublicId]) byTarget[d.targetPublicId] = d;
    discountCtx = { kind, options: { frequencies: freqs, durations: durs, mealSizes: sizes, foodCategories: categories }, byTarget };
  }

  return { resource, discountCtx, rows: rows as unknown as CatalogWireRow[], dynamicOptions, sort, extras, total, page: page.page, size: page.size };
}

export async function trialSettingsPageData() {
  const orgId = await resolveRequestOrg();
  // Inactive categories included, and their delivery options straight from the table: staff set Health up before it is live.
  const [categories, app, options] = await Promise.all([
    foodCategoryRef({ fresh: true }),
    getAppSettings(),
    db.select({ key: deliveryFrequencies.key, name: deliveryFrequencies.name, weekdays: deliveryFrequencies.weekdays, foodCategory: deliveryFrequencies.foodCategory })
      .from(deliveryFrequencies)
      .where(and(eq(deliveryFrequencies.active, true), scopedTo(deliveryFrequencies.organizationId, orgId)))
      .orderBy(asc(deliveryFrequencies.id)),
  ]);
  const forms = await Promise.all(categories.map(async (c) => {
    const template = TEMPLATES[c.template];
    const frequencies = options.filter((f) => f.foodCategory === c.key).map((f) => ({
      key: f.key,
      name: f.name,
      weekdays: orderDeliveryDays({ frequencyKey: f.key, weekdays: f.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }),
    }));
    return {
      category: { key: c.key, name: c.name, active: c.active, unit: template.unit, ordering: template.ordering, weeklyMax: weeklyLimits(c, template, app).max },
      value: await getTrialSettings(orgId, c.key),
      frequencies,
    };
  }));
  return { forms };
}

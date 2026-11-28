import { asc, eq, inArray, sql, type Column as DrizzleColumn, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { FilterCondition } from "@foundry/commons/model/condition";
import { zonedDateIso } from "@foundry/commons";
import { db } from "@/db/client";
import { addons, categoryCostRates, deliveryFrequencies, dishCategories, discounts, dishes, durationPackages, foodCategories, mealSizeItems, mealSizes, plans } from "@/db/schema";
import { getAppSettings } from "@/lib/settings";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";

type CategoryRow = Awaited<ReturnType<typeof dishCategoriesService.enabledCategories>>[number];
export type PlanRow = { id: bigint; publicId: string; name: string; active: boolean; foodCategory: string };
export type DiscountTargetRows = [
  { id: bigint; publicId: string; name: string }[],
  { id: bigint; publicId: string; weeks: number }[],
  { publicId: string; name: string }[],
];

export interface CatalogLoadCtx {
  categoryRows: CategoryRow[];
  allPlanRows: PlanRow[];
  planRows: PlanRow[];
  targetRows: DiscountTargetRows | null;
}

export type CompositionCategoryOption = { value: string; label: string; tuUnitType: "weight" | "count"; tuUnitSize: number; tuUnitLabel: string };
export type DishName = { id: string; name: string; planName: string; active: boolean };

export interface EditorExtras {
  /** Options for fields with FieldDef.scopedBy: field key, then the parent field's value. */
  scopedOptions?: Record<string, Record<string, { value: string; label: string }[]>>;
  compositionCategories?: CompositionCategoryOption[];
  plansByCategory?: Record<string, { value: string; label: string }[]>;
  /** Plan publicId -> food category key, for the read-only Food category line in plan-scoped forms. */
  planFoodCategory?: Record<string, string>;
  dishNames?: DishName[];
  /** Cost rates preview: each category's TU unit and the portion sizes meal sizes actually use. */
  costPreview?: Record<string, { label: string; unit: CompositionCategoryOption; tus: number[] }>;
}

export type CatalogRow = Record<string, unknown> & { publicId: string };

export interface ResourceHooks {
  table: PgTable;
  /** Always-on list filter: rows staff must never see or edit through this resource. */
  scope?: SQL;
  /** Load every plan even when no field's options come from plans. */
  needsPlans?: boolean;
  /** A facet the generic column resolver cannot express. Null = not handled here. */
  filter?: (f: FilterCondition, columns: Record<string, DrizzleColumn>) => { sql: SQL | undefined } | null;
  extras?: (ctx: CatalogLoadCtx) => Promise<EditorExtras>;
  /** Fill in what the generic column flatten cannot see (FKs in publicId space, join tables). */
  hydrate?: (rows: CatalogRow[], raw: Record<string, unknown>[], ctx: CatalogLoadCtx) => Promise<void>;
}

const filterValues = (f: FilterCondition) => (Array.isArray(f.value) ? f.value : [f.value]) as string[];

// Plan-scoped rows have no food category column: they take their plan's.
const planScopedFoodFilter: ResourceHooks["filter"] = (f, columns) => {
  if (f.field !== "foodCategory") return null;
  const vals = filterValues(f);
  if (!vals.length) return { sql: undefined };
  return { sql: sql`${columns.planId} in (select id from plans where food_category in ${vals})` };
};

const compositionOption = (c: Pick<CategoryRow, "key" | "label" | "tuUnitType" | "tuUnitLabel"> & { tuUnitSize: string | number }): CompositionCategoryOption => ({
  value: c.key, label: c.label, tuUnitType: c.tuUnitType, tuUnitSize: Number(c.tuUnitSize), tuUnitLabel: c.tuUnitLabel,
});

// Dishes and add-ons store planId as a bigint FK, so hydrate it to the publicId space the select dropdown uses.
function hydratePlanId(rows: CatalogRow[], raw: Record<string, unknown>[], ctx: CatalogLoadCtx) {
  const planPublicById = new Map(ctx.allPlanRows.map((p) => [p.id, p.publicId]));
  const foodById = new Map(ctx.allPlanRows.map((p) => [p.id, p.foodCategory]));
  rows.forEach((dto, i) => {
    dto.planId = raw[i].planId == null ? "" : (planPublicById.get(raw[i].planId as bigint) ?? "");
    dto.foodCategory = foodById.get(raw[i].planId as bigint) ?? "";
  });
  return planPublicById;
}

export const RESOURCE_HOOKS: Record<string, ResourceHooks> = {
  dishes: {
    table: dishes,
    filter: planScopedFoodFilter,
    // Category options are scoped by the dish's own plan (category scopedBy planId), so a category not
    // attached to that plan is never offered. Sent as a map so switching the plan dropdown is instant.
    async extras(ctx) {
      const entries = await Promise.all(
        ctx.planRows.map(async (p) => [
          p.publicId,
          (await dishCategoriesService.forPlan(p.id)).map(compositionOption),
        ] as const),
      );
      // The table is paginated, so the duplicate hint needs the whole catalog, not just this page's
      // rows. Inactive included: the server rejects those too.
      const dishNames = await db.select({ id: dishes.publicId, name: dishes.name, planName: plans.name, active: dishes.active })
        .from(dishes).innerJoin(plans, eq(plans.id, dishes.planId));
      return { scopedOptions: { category: Object.fromEntries(entries) }, dishNames };
    },
    async hydrate(rows, raw, ctx) {
      hydratePlanId(rows, raw, ctx);
    },
  },
  addons: {
    table: addons,
    filter: planScopedFoodFilter,
    async hydrate(rows, raw, ctx) {
      const planPublicById = hydratePlanId(rows, raw, ctx);
      rows.forEach((dto, i) => {
        dto.fallbackPlanIds = ((raw[i].fallbackPlanIds as bigint[] | null) ?? []).flatMap((id) => planPublicById.get(id) ?? []);
      });
    },
  },
  "cost-rates": {
    table: categoryCostRates,
    async extras(ctx) {
      const used = await db.selectDistinct({ category: mealSizeItems.category, tu: mealSizeItems.tuAmount }).from(mealSizeItems);
      const costPreview: NonNullable<EditorExtras["costPreview"]> = {};
      for (const c of ctx.categoryRows) {
        const tus = [...new Set(used.filter((u) => u.category === c.key).map((u) => Number(u.tu)))].sort((a, b) => a - b);
        costPreview[c.key] = { label: c.label, unit: compositionOption(c), tus: tus.length ? tus : [1] };
      }
      return { costPreview };
    },
    async hydrate(rows, raw, ctx) {
      hydratePlanId(rows, raw, ctx);
    },
  },
  "dish-categories": {
    table: dishCategories,
    // Plan membership lives in a join table, so it filters by existence rather than by a column on the row.
    filter(f, columns) {
      if (f.field !== "planIds" && f.field !== "foodCategory") return null;
      const vals = filterValues(f);
      if (!vals.length) return { sql: undefined };
      const byFood = f.field === "foodCategory";
      return {
        sql: sql`exists (
        select 1 from category_plans j
        join plans p on p.id = j.plan_id
        where j.category_id = ${columns.id}
          and ${byFood ? sql`p.food_category` : sql`p.public_id`} in ${vals}
      )`,
      };
    },
    // Slots carry plan membership in a join table, so hydrate planIds (plan publicIds) for the multiselect.
    async hydrate(rows, _raw, ctx) {
      const byRow = await dishCategoriesService.plansByCategory();
      const foodByPublic = new Map(ctx.allPlanRows.map((p) => [p.publicId, p.foodCategory]));
      for (const dto of rows) {
        dto.planIds = byRow.get(dto.publicId) ?? [];
        dto.foodCategory = [...new Set((dto.planIds as string[]).flatMap((id) => foodByPublic.get(id) ?? []))];
      }
    },
  },
  plans: { table: plans },
  "meal-sizes": {
    table: mealSizes,
    // Custom meal sizes are per-customer compositions managed under Catalog → Custom Meals; the
    // generic Meal Sizes list must never show (or let staff edit) them.
    scope: eq(mealSizes.custom, false),
    filter: planScopedFoodFilter,
    needsPlans: true,
    // Composition rows: category comes FIRST (not every category is attached to every plan), then the
    // plan select is scoped to whichever plans that category actually belongs to (category_plans).
    async extras(ctx) {
      const planPublicIdsByCategoryKey = await dishCategoriesService.plansByCategoryKey();
      const planByPublicId = new Map(ctx.planRows.map((p) => [p.publicId, p]));
      const plansByCategory: Record<string, { value: string; label: string }[]> = {};
      for (const c of ctx.categoryRows) {
        plansByCategory[c.key] = (planPublicIdsByCategoryKey.get(c.key) ?? []).flatMap((pubId) => {
          const p = planByPublicId.get(pubId);
          return p ? [{ value: p.publicId, label: p.name }] : [];
        });
      }
      return { compositionCategories: ctx.categoryRows.map(compositionOption), plansByCategory };
    },
    // The plan reference is stored as a bigint FK but the editor works in plan publicId space, and the
    // composition lives in a second table. Attach each row's items ordered by sortOrder.
    async hydrate(rows, raw, ctx) {
      const planPublicById = hydratePlanId(rows, raw, ctx);
      const mealSizeIds = raw.map((r) => r.id as bigint);
      const itemRows = mealSizeIds.length
        ? await db.select().from(mealSizeItems).where(inArray(mealSizeItems.mealSizeId, mealSizeIds)).orderBy(asc(mealSizeItems.sortOrder))
        : [];
      const itemsByMealSize = new Map<bigint, Record<string, unknown>[]>();
      for (const it of itemRows) {
        const bucket = itemsByMealSize.get(it.mealSizeId) ?? [];
        bucket.push({
          name: it.name,
          category: it.category,
          planId: planPublicById.get(it.planId) ?? "",
          // numeric column ⇒ string in Drizzle; blank the null so the Input renders empty.
          tuAmount: String(it.tuAmount),
          maxTuAmount: it.maxTuAmount == null ? "" : String(it.maxTuAmount),
          role: it.role,
        });
        itemsByMealSize.set(it.mealSizeId, bucket);
      }
      rows.forEach((dto, i) => {
        dto.items = itemsByMealSize.get(raw[i].id as bigint) ?? [];
      });
    },
  },
  "delivery-frequencies": { table: deliveryFrequencies },
  "food-categories": { table: foodCategories },
  "duration-packages": { table: durationPackages },
  discounts: {
    table: discounts,
    async hydrate(rows, raw, ctx) {
      const { targetRows } = ctx;
      if (!targetRows) return;
      const { timezone } = await getAppSettings();
      const publicById = new Map<bigint, string>([...targetRows[0], ...targetRows[1]].map((t) => [t.id, t.publicId]));
      rows.forEach((dto, i) => {
        const r = raw[i];
        dto.targetId = r.targetId == null ? "all" : (publicById.get(r.targetId as bigint) ?? "");
        dto.startsAt = r.startsAt == null ? "" : zonedDateIso(Number(r.startsAt), timezone);
        dto.endsAt = r.endsAt == null ? "" : zonedDateIso(Number(r.endsAt), timezone);
      });
    },
  },
};

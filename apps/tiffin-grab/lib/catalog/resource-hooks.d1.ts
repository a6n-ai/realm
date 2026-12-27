import { zonedDateIso } from "@foundry/commons";
import type { FilterCondition } from "@foundry/commons/model/condition";
import { asc, eq, inArray, sql, type Column as DrizzleColumn, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { sectionFormValues } from "@/lib/catalog/meal-style-sections.d1";
import { DEFAULT_MEAL_STYLE } from "@/lib/catalog/meal-styles";
import { enabledCategories, forPlan, plansByCategory, plansByCategoryKey } from "@/lib/menu/dish-categories.d1";

type CategoryRow = Awaited<ReturnType<typeof enabledCategories>>[number];
export type PlanRow = { id: string; publicId: string; name: string; active: boolean; foodCategory: string };
export type DiscountTargetRows = [
  { id: string; publicId: string; name: string }[],
  { id: string; publicId: string; weeks: number }[],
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
  scopedOptions?: Record<string, Record<string, { value: string; label: string }[]>>;
  compositionCategories?: CompositionCategoryOption[];
  plansByCategory?: Record<string, { value: string; label: string }[]>;
  planFoodCategory?: Record<string, string>;
  dishNames?: DishName[];
  costPreview?: Record<string, { label: string; unit: CompositionCategoryOption; tus: number[] }>;
}

export type CatalogRow = Record<string, unknown> & { publicId: string };

export interface ResourceHooksD1 {
  table: SQLiteTable;
  scope?: SQL;
  needsPlans?: boolean;
  filter?: (f: FilterCondition, columns: Record<string, DrizzleColumn>) => { sql: SQL | undefined } | null;
  extras?: (db: Db, ctx: CatalogLoadCtx) => Promise<EditorExtras>;
  hydrate?: (db: Db, rows: CatalogRow[], raw: Record<string, unknown>[], ctx: CatalogLoadCtx, timezone: string) => Promise<void>;
}

const filterValues = (f: FilterCondition) => (Array.isArray(f.value) ? f.value : [f.value]) as string[];

const planScopedFoodFilter: NonNullable<ResourceHooksD1["filter"]> = (f, columns) => {
  if (f.field !== "foodCategory") return null;
  const vals = filterValues(f);
  if (!vals.length) return { sql: undefined };
  return { sql: sql`${columns.planId} in (select id from plans where food_category in (select value from json_each(${JSON.stringify(vals)})))` };
};

const compositionOption = (
  c: Pick<CategoryRow, "key" | "label" | "tuUnitType" | "tuUnitLabel"> & { tuUnitSize: string | number },
): CompositionCategoryOption => ({
  value: c.key,
  label: c.label,
  tuUnitType: c.tuUnitType,
  tuUnitSize: Number(c.tuUnitSize),
  tuUnitLabel: c.tuUnitLabel,
});

function hydratePlanId(rows: CatalogRow[], raw: Record<string, unknown>[], ctx: CatalogLoadCtx) {
  const planPublicById = new Map(ctx.allPlanRows.map((p) => [p.id, p.publicId]));
  const foodById = new Map(ctx.allPlanRows.map((p) => [p.id, p.foodCategory]));
  rows.forEach((dto, i) => {
    const pid = raw[i]?.planId as string | null | undefined;
    dto.planId = pid == null ? "" : (planPublicById.get(pid) ?? "");
    dto.foodCategory = pid == null ? "" : (foodById.get(pid) ?? "");
  });
  return planPublicById;
}

export const RESOURCE_HOOKS_D1: Record<string, ResourceHooksD1> = {
  dishes: {
    table: s.dishes,
    filter: planScopedFoodFilter,
    async extras(db, ctx) {
      const entries = await Promise.all(
        ctx.planRows.map(async (p) => [p.publicId, (await forPlan(db, p.id)).map(compositionOption)] as const),
      );
      const dishNames = await db
        .select({ id: s.dishes.id, name: s.dishes.name, planName: s.plans.name, active: s.dishes.active })
        .from(s.dishes)
        .innerJoin(s.plans, eq(s.plans.id, s.dishes.planId))
        // Only dishes of plans this viewer can see: ctx.planRows is already scoped to their clients.
        .where(sql`${s.dishes.planId} in (select value from json_each(${JSON.stringify(ctx.planRows.map((p) => p.id))}))`);
      return { scopedOptions: { category: Object.fromEntries(entries) }, dishNames };
    },
    async hydrate(_db, rows, raw, ctx) {
      hydratePlanId(rows, raw, ctx);
    },
  },
  addons: {
    table: s.addons,
    filter: planScopedFoodFilter,
    async hydrate(_db, rows, raw, ctx) {
      const planPublicById = hydratePlanId(rows, raw, ctx);
      rows.forEach((dto, i) => {
        dto.fallbackPlanIds = ((raw[i]?.fallbackPlanIds as string[] | null) ?? []).flatMap((id) => planPublicById.get(id) ?? []);
      });
    },
  },
  "cost-rates": {
    table: s.categoryCostRates,
    async extras(db, ctx) {
      const used = await db.selectDistinct({ category: s.mealSizeItems.category, tu: s.mealSizeItems.tuAmount }).from(s.mealSizeItems);
      const costPreview: NonNullable<EditorExtras["costPreview"]> = {};
      for (const c of ctx.categoryRows) {
        const tus = [...new Set(used.filter((u) => u.category === c.key).map((u) => Number(u.tu)))].sort((a, b) => a - b);
        costPreview[c.key] = { label: c.label, unit: compositionOption(c), tus: tus.length ? tus : [1] };
      }
      return { costPreview };
    },
    async hydrate(_db, rows, raw, ctx) {
      hydratePlanId(rows, raw, ctx);
    },
  },
  "dish-categories": {
    table: s.dishCategories,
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
            and ${byFood ? sql`p.food_category` : sql`p.id`} in (select value from json_each(${JSON.stringify(vals)}))
        )`,
      };
    },
    async hydrate(db, rows, _raw, ctx) {
      const byRow = await plansByCategory(db);
      const foodByPublic = new Map(ctx.allPlanRows.map((p) => [p.publicId, p.foodCategory]));
      for (const dto of rows) {
        dto.planIds = byRow.get(dto.publicId) ?? [];
        dto.foodCategory = [...new Set((dto.planIds as string[]).flatMap((id) => foodByPublic.get(id) ?? []))];
      }
    },
  },
  plans: { table: s.plans },
  "meal-sizes": {
    table: s.mealSizes,
    scope: eq(s.mealSizes.custom, false),
    filter(f, columns) {
      if (f.field !== "mealStyle") return planScopedFoodFilter(f, columns);
      const vals = filterValues(f);
      return { sql: vals.length ? inArray(sql`coalesce(${s.mealSizes.mealStyle}, ${DEFAULT_MEAL_STYLE})`, vals) : undefined };
    },
    needsPlans: true,
    async extras(db, ctx) {
      const planIdsByCategoryKey = await plansByCategoryKey(db);
      const planByPublicId = new Map(ctx.planRows.map((p) => [p.publicId, p]));
      const out: Record<string, { value: string; label: string }[]> = {};
      for (const c of ctx.categoryRows) {
        out[c.key] = (planIdsByCategoryKey.get(c.key) ?? []).flatMap((pubId) => {
          const p = planByPublicId.get(pubId);
          return p ? [{ value: p.publicId, label: p.name }] : [];
        });
      }
      return { compositionCategories: ctx.categoryRows.map(compositionOption), plansByCategory: out };
    },
    async hydrate(db, rows, raw, ctx) {
      const planPublicById = hydratePlanId(rows, raw, ctx);
      const mealSizeIds = raw.map((r) => r.id as string);
      const itemRows = mealSizeIds.length
        ? await db.select().from(s.mealSizeItems).where(inArray(s.mealSizeItems.mealSizeId, mealSizeIds)).orderBy(asc(s.mealSizeItems.sortOrder))
        : [];
      const itemsByMealSize = new Map<string, Record<string, unknown>[]>();
      for (const it of itemRows) {
        if (!it.mealSizeId) continue;
        const bucket = itemsByMealSize.get(it.mealSizeId) ?? [];
        bucket.push({
          name: it.name,
          category: it.category,
          planId: planPublicById.get(it.planId) ?? "",
          tuAmount: String(it.tuAmount),
          maxTuAmount: it.maxTuAmount == null ? "" : String(it.maxTuAmount),
          role: it.role,
        });
        itemsByMealSize.set(it.mealSizeId, bucket);
      }
      rows.forEach((dto, i) => {
        dto.items = itemsByMealSize.get(raw[i]?.id as string) ?? [];
      });
    },
  },
  "delivery-frequencies": { table: s.deliveryFrequencies },
  "food-categories": {
    table: s.foodCategories,
    async hydrate(_db, rows, raw) {
      rows.forEach((dto, i) => { dto.mealStyle = raw[i]!.mealStyle ?? null; });
    },
  },
  "meal-styles": {
    table: s.mealStyles,
    async hydrate(db, rows) {
      const values = await sectionFormValues(db, rows.map((r) => String(r.key)));
      for (const dto of rows) Object.assign(dto, values.get(String(dto.key)));
    },
  },
  "duration-packages": { table: s.durationPackages },
  discounts: {
    table: s.discounts,
    async hydrate(_db, rows, raw, ctx, timezone) {
      const { targetRows } = ctx;
      if (!targetRows) return;
      const publicById = new Map<string, string>([...targetRows[0], ...targetRows[1]].map((t) => [t.id, t.publicId]));
      rows.forEach((dto, i) => {
        const r = raw[i]!;
        dto.targetId = r.targetId == null ? "all" : (publicById.get(r.targetId as string) ?? "");
        dto.startsAt = r.startsAt == null ? "" : zonedDateIso(Number(r.startsAt), timezone);
        dto.endsAt = r.endsAt == null ? "" : zonedDateIso(Number(r.endsAt), timezone);
      });
    },
  },
};

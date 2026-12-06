import { ONGOING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { ValidationError, cutoffMsFor } from "@foundry/commons";
import { UpdatableRepository } from "@foundry/database";
import { and, eq, or } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { db } from "@/db/client";
import { addons, categoryCostRates, deliveryFrequencies, deliveryStrategies, discounts, durationPackages, foodCategories, mealSizeItems, mealSizes, orders, plans } from "@/db/schema";
import { categoryCountsFromItems } from "@/lib/menu/pick-size";
import { RESOURCES, slug } from "@/lib/catalog/resource-config";
import {
  emptyActiveCompositionMessage,
  maxTuBelowBaseMessage,
  unknownPlanCategoryMessage,
} from "@/lib/menu/admin-config-guards";
import { getAppSettings } from "@/lib/settings";
import { assertFoodCategory, invalidateFoodCategories } from "@/lib/catalog/food-category-ref";
import type { PlanType } from "@/db/schema/enums";
import { TEMPLATES, weeklyLimits } from "@/lib/catalog/templates";
import { evictReleasedWeeks } from "@/lib/menu/menu.service";
import { dishCategoriesService } from "../menu/dish-categories.service";
import { invalidateDishCategories } from "@/lib/menu/dish-category-ref";
import { invalidateMealSizeFacts } from "@/lib/menu/meal-size-facts";
import { invalidatePausePackages } from "@/lib/deliveries/pause-package-cache";
import { invalidateFilterOptions } from "@/lib/list/filter-options-cache";
import { SessionUpdatableService } from "../services/session-service";
import { parsePatch } from "../services/parse-patch";

// "Delete" retires the row (active=false) so historical orders that reference
// it stay valid; the wizard loader filters these out, the admin editor shows them.
class SoftDeleteService<TTable extends PgTable> extends SessionUpdatableService<TTable> {
  async delete(id: string): Promise<number> {
    await this.update(id, { active: false });
    return 1;
  }
}

// Validates every write against the resource's zod schema before it reaches the
// repository, so any caller (action, seed, future API) is held to the same shape.
class CatalogService<TTable extends PgTable> extends SoftDeleteService<TTable> {
  constructor(repo: UpdatableRepository<TTable>, private schema: z.ZodObject<z.ZodRawShape>) {
    super(repo);
  }
  // Plans carry plan_type (dish-category ref); duration packages feed the pause-limit display cache.
  async create(values: Record<string, unknown>) {
    const row = await super.create(this.schema.parse(values));
    await this.evictDerived();
    return row;
  }
  async update(id: string, patch: Record<string, unknown>) {
    const row = await super.update(id, parsePatch(this.schema, patch));
    await this.evictDerived();
    return row;
  }
  private async evictDerived() {
    await invalidateDishCategories();
    await invalidatePausePackages();
    await invalidateFilterOptions();
    await invalidateFoodCategories();
    await evictReleasedWeeks();
  }
}

// plans.plan_type is the category's template, copied on every write so week math can keep reading it.
// A client-sent planType is never trusted: it is dropped and re-derived from the category.
class PlanService extends CatalogService<typeof plans> {
  async create(values: Record<string, unknown>) {
    const { planType: _ignored, ...rest } = values;
    const { template } = await assertFoodCategory(String(rest.foodCategory ?? ""));
    return super.create({ ...rest, planType: template });
  }
  async update(id: string, patch: Record<string, unknown>) {
    const { planType: _ignored, ...rest } = patch;
    const plan = (await this.read(id)) as { id: bigint; foodCategory: string };
    const key = rest.foodCategory === undefined ? plan.foodCategory : String(rest.foodCategory);
    const { template } = await assertFoodCategory(key);
    if (key !== plan.foodCategory) {
      const [used] = await db.select({ id: orders.id }).from(orders).where(eq(orders.planId, plan.id)).limit(1);
      if (used) throw new ValidationError("This plan has orders, so its food category cannot change");
    }
    return super.update(id, { ...rest, planType: template });
  }
}

class DeliveryFrequencyService extends CatalogService<typeof deliveryFrequencies> {
  async create(values: Record<string, unknown>) {
    await assertFoodCategory(String(values.foodCategory ?? ""));
    return super.create(values);
  }
  async update(id: string, patch: Record<string, unknown>) {
    if (patch.foodCategory !== undefined) await assertFoodCategory(String(patch.foodCategory));
    return super.update(id, patch);
  }
}

type CompositionItem = {
  name: string;
  category: string;
  planId: string;
  tuAmount: string;
  maxTuAmount: string | null;
  role?: "main" | "side_1" | "side_2";
};

// A meal size owns a `meal_size_items` composition and belongs to exactly one
// plan. The generic CatalogService can't express either: the plan dropdown works
// in publicId space (resolved to plans.id on write, mirroring menu.service), and
// the items are a second table that must be full-replaced atomically. This
// subclass keeps SoftDeleteService's retire/restore and the base session audit
// stamping on the parent `meal_sizes` row.
class MealSizeService extends SoftDeleteService<typeof mealSizes> {
  private schema = RESOURCES["meal-sizes"].schema;

  async create(values: Record<string, unknown>) {
    return this.persist(null, this.schema.parse(values), true);
  }

  async update(id: string, patch: Record<string, unknown>) {
    return this.persist(id, parsePatch(this.schema, patch), false);
  }

  private async persist(id: string | null, parsed: Record<string, unknown>, isCreate: boolean) {
    const { items, planId, ...rest } = parsed as {
      items?: CompositionItem[];
      planId?: string;
      active?: boolean;
    } & Record<string, unknown>;

    const parentPatch: Record<string, unknown> = { ...rest };
    if (planId !== undefined) parentPatch.planId = await resolvePlanId(planId);
    // `components` is derived from the category labels, never hand-edited.

    // Resolve plan for plan-scoped category checks (create requires planId; update may inherit).
    let resolvedPlanId: bigint | null = (parentPatch.planId as bigint | undefined) ?? null;
    let currentlyActive = true;
    let mealSizeInternalId: bigint | null = null;
    if (id) {
      const [existing] = await db
        .select({ id: mealSizes.id, planId: mealSizes.planId, active: mealSizes.active, custom: mealSizes.custom })
        .from(mealSizes)
        .where(eq(mealSizes.publicId, id))
        .limit(1);
      if (existing?.custom) throw new ValidationError("Custom meal sizes are managed by the backend, not Meal Sizes.");
      mealSizeInternalId = existing?.id ?? null;
      if (resolvedPlanId == null) resolvedPlanId = existing?.planId ?? null;
      currentlyActive = existing?.active ?? true;
    }
    const willBeActive = parentPatch.active !== undefined ? Boolean(parentPatch.active) : currentlyActive;

    // Validate every category soft-ref BEFORE any write, so a bad row rejects the
    // whole save (create/update + item replace) rather than half-applying it.
    // Each item picks its OWN plan, independent of the meal size's own planId —
    // that's a filter/default only, never enforced against the item rows.
    let rows: (typeof mealSizeItems.$inferInsert)[] | undefined;
    if (items !== undefined) {
      if (items.length === 0 && willBeActive) {
        throw new ValidationError(emptyActiveCompositionMessage());
      }

      const maxTuErr = maxTuBelowBaseMessage(items);
      if (maxTuErr) throw new ValidationError(maxTuErr);

      const resolved = await resolveCompositionRows(items);
      parentPatch.components = resolved.components;
      rows = resolved.rows;
    } else if (willBeActive && mealSizeInternalId != null && !currentlyActive) {
      // Restore / re-activate without re-sending items: still refuse an empty composition.
      const existingItems = await db
        .select({ id: mealSizeItems.id })
        .from(mealSizeItems)
        .where(eq(mealSizeItems.mealSizeId, mealSizeInternalId))
        .limit(1);
      if (existingItems.length === 0) throw new ValidationError(emptyActiveCompositionMessage());
    }

    // Parent upsert through the base path preserves createdBy/updatedBy stamping
    // and the audit-trail write.
    const parent = isCreate ? await super.create(parentPatch) : await super.update(id as string, parentPatch);
    const mealSizeId = (parent as { id: bigint }).id;
    await invalidateMealSizeFacts();
    await invalidateFilterOptions();

    if (rows !== undefined) {
      const itemRows = rows;
      const newCategoryCounts = categoryCountsFromItems(itemRows);
      const newMealSlots = Object.keys(newCategoryCounts);

      await db.transaction(async (tx) => {
        await tx.delete(mealSizeItems).where(eq(mealSizeItems.mealSizeId, mealSizeId));
        if (itemRows.length) await tx.insert(mealSizeItems).values(itemRows.map((r) => ({ ...r, mealSizeId })));

        // Option A: Active subscriptions dynamically reflect the current admin composition.
        // Sync active, paused, and pending subscriptions to the updated category counts and slots.
        await tx
          .update(orders)
          .set({
            categoryCounts: newCategoryCounts,
            mealSlots: newMealSlots,
            updatedAt: Date.now(),
          })
          .where(
            and(
              eq(orders.mealSizeId, mealSizeId),
              orderStatusIn(ONGOING),
            ),
          );
      });
    }
    await invalidateMealSizeFacts();
    await invalidateFilterOptions();
    return parent;
  }

}

async function resolvePlanId(value: string): Promise<bigint> {
  const [row] = await db
    .select({ id: plans.id })
    .from(plans)
    .where(or(eq(plans.publicId, value), eq(plans.key, value)))
    .limit(1);
  if (!row) throw new ValidationError(`Unknown plan: ${value}`);
  return row.id;
}

/**
 * Meal-size item rows, shared by Catalog meal sizes and admin custom meals. Each row names its own
 * plan (publicId or key), independent of the meal size's plan, and its category must be on that
 * plan (Catalog → Dish categories). Returns the insert rows (mealSizeId still 0n) and components.
 */
export async function resolveCompositionRows(
  items: { category: string; planId: string; tuAmount: string; maxTuAmount?: string | null; role?: "main" | "side_1" | "side_2" }[],
): Promise<{ components: string[]; rows: (typeof mealSizeItems.$inferInsert)[] }> {
  const itemPlanIds = await Promise.all(items.map((i) => resolvePlanId(i.planId)));
  const catsByPlan = new Map(
    await Promise.all([...new Set(itemPlanIds)].map(async (pid) => [pid, await dishCategoriesService.forPlan(pid, { fresh: true })] as const)),
  );
  const rows = items.map((item, index) => {
    const label = catsByPlan.get(itemPlanIds[index])?.find((c) => c.key === item.category)?.label;
    if (!label) throw new ValidationError(unknownPlanCategoryMessage(item.category));
    return {
      mealSizeId: 0n, // placeholder; set once the parent id is known
      name: label,
      category: item.category,
      planId: itemPlanIds[index],
      label,
      tuAmount: item.tuAmount,
      maxTuAmount: item.maxTuAmount ?? null,
      sortOrder: index,
      role: item.role ?? "main",
    };
  });
  return { components: rows.map((r) => r.label), rows };
}

const DISCOUNT_TARGETS = {
  delivery: { table: deliveryFrequencies, label: "delivery frequency" },
  duration: { table: durationPackages, label: "duration package" },
  meal_size: { table: mealSizes, label: "meal size" },
  waiver_strategy: { table: deliveryStrategies, label: "delivery strategy" },
} as const;

// Discounts store dates as epoch ms and the target as a bigint soft ref, while the form
// works in yyyy-mm-dd and target publicIds — this resolves both and checks target vs kind.
class DiscountService extends SoftDeleteService<typeof discounts> {
  private schema = RESOURCES.discounts.schema;

  async create(values: Record<string, unknown>) {
    const parsed = this.schema.parse(values) as Record<string, unknown>;
    parsed.key = await this.uniqueKey((parsed.key as string | undefined) || slug(String(parsed.name)) || "discount");
    return super.create(await this.toRow(parsed, null));
  }

  async update(id: string, patch: Record<string, unknown>) {
    const parsed = parsePatch(this.schema, patch);
    delete parsed.key; // immutable after create, like every keyed resource
    // Any field a rule reads is checked against the merged row, so a patch without foodCategory keeps the stored one.
    const checked = ["kind", "targetId", "foodCategory", "minEatingDays", "minTiffins"].some((k) => parsed[k] !== undefined);
    const stored = checked ? ((await this.read(id)) as StoredDiscount) : null;
    return super.update(id, await this.toRow(parsed, stored));
  }

  private async uniqueKey(base: string) {
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      const [hit] = await db.select({ id: discounts.id }).from(discounts).where(eq(discounts.key, candidate)).limit(1);
      if (!hit) return candidate;
    }
  }

  private async toRow(parsed: Record<string, unknown>, stored: StoredDiscount | null) {
    const out: Record<string, unknown> = { ...parsed };
    const kind = (parsed.kind as string | undefined) ?? stored?.kind;
    const foodCategory = (parsed.foodCategory as string | undefined) ?? stored?.foodCategory;
    const minEatingDays = parsed.minEatingDays !== undefined ? (parsed.minEatingDays as number | null) : stored?.minEatingDays;
    const minTiffins = parsed.minTiffins !== undefined ? (parsed.minTiffins as number | null) : stored?.minTiffins;
    if (parsed.targetId !== undefined) {
      if (parsed.targetId === null) out.targetId = null;
      else {
        const { table, label } = DISCOUNT_TARGETS[kind as keyof typeof DISCOUNT_TARGETS] ?? DISCOUNT_TARGETS.delivery;
        const [row] = await db.select({ id: table.id }).from(table).where(eq(table.publicId, parsed.targetId as string)).limit(1);
        if (!row) throw new ValidationError(`Target does not match a ${label}`);
        out.targetId = row.id;
      }
    }
    const targetId = (out.targetId !== undefined ? out.targetId : stored?.targetId) as bigint | null | undefined;
    // Flat $ only means something as a meal size's list price; the additive engine reads percent alone.
    if (parsed.amount != null && kind !== undefined && kind !== "meal_size") throw new ValidationError("A flat $ amount is only for meal-size discounts");
    if (parsed.amount != null && Number(parsed.percent ?? 0) > 0) throw new ValidationError("Use a percent or a flat $ amount, not both");
    if (minEatingDays != null && minTiffins != null) throw new ValidationError("Use a minimum of eating days or of plan size, not both");
    if (minEatingDays != null && kind !== undefined && kind !== "delivery") throw new ValidationError("Only delivery discounts use minimum eating days");
    if (minTiffins != null && kind !== undefined && kind !== "delivery" && kind !== "duration") throw new ValidationError("Only delivery and plan-length discounts use a minimum plan size");
    if (foodCategory !== undefined) {
      const category = await assertFoodCategory(foodCategory);
      if (minEatingDays != null && TEMPLATES[category.template].ordering === "quantity") throw new ValidationError("Meal plans have no eating days");
      // Checkout counts meals only for a quantity category; a days tier would be advertised and never applied.
      if (minTiffins != null && TEMPLATES[category.template].ordering === "days") throw new ValidationError("Plan-size minimums are for meal categories");
      if (targetId != null && (kind === "delivery" || kind === "meal_size")) await this.assertTargetInCategory(kind, targetId, foodCategory);
    }
    if (kind?.startsWith("waiver_")) {
      // Waivers are always-on or date-windowed; only a strategy waiver names a target.
      if (parsed.minWeeks != null) throw new ValidationError("Waivers don't use a minimum plan length");
      if (kind === "waiver_strategy" && parsed.targetId === null) throw new ValidationError("Pick the strategy whose fee is waived");
      if (kind !== "waiver_strategy" && parsed.targetId) throw new ValidationError("This waiver doesn't take a target");
      if (parsed.percent !== undefined && Number(parsed.percent) <= 0) throw new ValidationError("Waive more than 0%");
    }
    const { timezone } = await getAppSettings();
    if (parsed.startsAt !== undefined) out.startsAt = parsed.startsAt ? cutoffMsFor(parsed.startsAt as string, 0, timezone) : null;
    // Inclusive end date: last minute of that local day.
    if (parsed.endsAt !== undefined) out.endsAt = parsed.endsAt ? cutoffMsFor(parsed.endsAt as string, 23, timezone) + 3_599_999 : null;
    if (typeof out.startsAt === "number" && typeof out.endsAt === "number" && out.endsAt < out.startsAt) {
      throw new ValidationError("End date cannot be before start date");
    }
    return out;
  }

  /** A delivery option or meal size only discounts within its own food category (a meal size's category is its plan's). */
  private async assertTargetInCategory(kind: "delivery" | "meal_size", targetId: bigint, foodCategory: string) {
    const [hit] = kind === "delivery"
      ? await db.select({ category: deliveryFrequencies.foodCategory }).from(deliveryFrequencies).where(eq(deliveryFrequencies.id, targetId)).limit(1)
      : await db.select({ category: plans.foodCategory }).from(mealSizes).innerJoin(plans, eq(plans.id, mealSizes.planId)).where(eq(mealSizes.id, targetId)).limit(1);
    if (hit && hit.category !== foodCategory) {
      throw new ValidationError(kind === "delivery" ? "That delivery option belongs to another food category" : "That meal size belongs to another food category");
    }
  }
}

type StoredDiscount = { kind: string; foodCategory: string; targetId: bigint | null; minEatingDays: number | null; minTiffins: number | null };

export const planService = new PlanService(new UpdatableRepository(db, plans, plans.publicId, plans.id), RESOURCES.plans.schema);
// A category's key and template are fixed once created: plans, weeks and coupons point at the key, and plans.plan_type copies the template.
class FoodCategoryService extends CatalogService<typeof foodCategories> {
  private fields = RESOURCES["food-categories"].schema;

  async create(values: Record<string, unknown>) {
    const parsed = this.fields.parse(values) as { template: PlanType; minUnitsPerWeek?: number | null; maxUnitsPerWeek?: number | null };
    assertWeeklyLimits({ template: parsed.template, minUnitsPerWeek: parsed.minUnitsPerWeek ?? null, maxUnitsPerWeek: parsed.maxUnitsPerWeek ?? null });
    return super.create(values);
  }

  async update(id: string, patch: Record<string, unknown>) {
    const touchesLimits = patch.minUnitsPerWeek !== undefined || patch.maxUnitsPerWeek !== undefined;
    if (patch.key !== undefined || patch.template !== undefined || touchesLimits) {
      const row = (await this.read(id)) as { key: string; template: PlanType; minUnitsPerWeek: number | null; maxUnitsPerWeek: number | null };
      if ((patch.key !== undefined && patch.key !== row.key) || (patch.template !== undefined && patch.template !== row.template)) {
        throw new ValidationError("A food category's key and template cannot change");
      }
      if (touchesLimits) {
        const parsed = parsePatch(this.fields, patch) as { minUnitsPerWeek?: number | null; maxUnitsPerWeek?: number | null };
        assertWeeklyLimits({
          template: row.template,
          minUnitsPerWeek: parsed.minUnitsPerWeek === undefined ? row.minUnitsPerWeek : parsed.minUnitsPerWeek,
          maxUnitsPerWeek: parsed.maxUnitsPerWeek === undefined ? row.maxUnitsPerWeek : parsed.maxUnitsPerWeek,
        });
      }
    }
    return super.update(id, patch);
  }
}

/** Checked against the merged value (the stored row plus the patch), so a patch of one limit is held to the other. */
function assertWeeklyLimits(c: { template: PlanType; minUnitsPerWeek: number | null; maxUnitsPerWeek: number | null }) {
  const { min, max } = weeklyLimits(c, TEMPLATES[c.template], { minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7 });
  if (min > max) throw new ValidationError("The weekly minimum can't be above the maximum");
  if (TEMPLATES[c.template].ordering === "days" && c.maxUnitsPerWeek != null && c.maxUnitsPerWeek > 7) {
    throw new ValidationError("A plan by eating days has at most 7 a week");
  }
}

export const foodCategoryService = new FoodCategoryService(new UpdatableRepository(db, foodCategories, foodCategories.publicId, foodCategories.id), RESOURCES["food-categories"].schema);
export const mealSizeService = new MealSizeService(new UpdatableRepository(db, mealSizes, mealSizes.publicId, mealSizes.id));
// The form picks the dish plan by publicId; the row stores plans.id.
class AddonService extends SoftDeleteService<typeof addons> {
  async create(values: Record<string, unknown>) {
    return super.create(await this.withPlanId(RESOURCES.addons.schema.parse(values)));
  }
  async update(id: string, patch: Record<string, unknown>) {
    return super.update(id, await this.withPlanId(parsePatch(RESOURCES.addons.schema, patch)));
  }
  private async withPlanId(parsed: Record<string, unknown>) {
    const out = { ...parsed };
    if (parsed.planId !== undefined) out.planId = parsed.planId == null ? null : await resolvePlanId(parsed.planId as string);
    if (Array.isArray(parsed.fallbackPlanIds)) {
      const ids = await Promise.all((parsed.fallbackPlanIds as string[]).map(resolvePlanId));
      // Order is the priority; the primary plan and repeats add nothing.
      out.fallbackPlanIds = ids.filter((id, i) => id !== out.planId && ids.indexOf(id) === i);
    }
    return out;
  }
}

export const addonService = new AddonService(new UpdatableRepository(db, addons, addons.publicId, addons.id));

class CostRateService extends SoftDeleteService<typeof categoryCostRates> {
  async create(values: Record<string, unknown>) {
    return super.create(await this.withPlanId(RESOURCES["cost-rates"].schema.parse(values)));
  }
  async update(id: string, patch: Record<string, unknown>) {
    return super.update(id, await this.withPlanId(parsePatch(RESOURCES["cost-rates"].schema, patch)));
  }
  private async withPlanId(parsed: Record<string, unknown>) {
    const out = { ...parsed };
    if (parsed.planId !== undefined) out.planId = parsed.planId ? await resolvePlanId(parsed.planId as string) : null;
    return out;
  }
}

export const costRateService = new CostRateService(new UpdatableRepository(db, categoryCostRates, categoryCostRates.publicId, categoryCostRates.id));
export const deliveryFrequencyService = new DeliveryFrequencyService(new UpdatableRepository(db, deliveryFrequencies, deliveryFrequencies.publicId, deliveryFrequencies.id), RESOURCES["delivery-frequencies"].schema);
export const durationPackageService = new CatalogService(new UpdatableRepository(db, durationPackages, durationPackages.publicId, durationPackages.id), RESOURCES["duration-packages"].schema);
export const discountService = new DiscountService(new UpdatableRepository(db, discounts, discounts.publicId, discounts.id));

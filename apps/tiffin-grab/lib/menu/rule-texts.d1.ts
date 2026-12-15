import { inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks } from "@/lib/menu/batch.d1";
import { enabledCategories } from "@/lib/menu/dish-categories.d1";
import { ruleText, type RuleLabels } from "@/lib/menu/meal-rule-text";
import type { MealRule } from "@/lib/menu/meal-rule-types";
import { listEnabledForOrder } from "@/lib/menu/meal-rules.d1";

/** The rules that apply to an order, as customer-facing sentences (scope-filtered only). */
export async function listRuleTextsForOrder(
  db: Db,
  planId: string,
  mealSizeId: string | null,
): Promise<{ publicId: string; text: string }[]> {
  const rules = await listEnabledForOrder(db, { planId, mealSizeId });
  if (rules.length === 0) return [];

  const needsLabels = rules.some((r) => !r.description?.trim());
  let labels: RuleLabels = { category: {}, plan: {}, dish: {} };
  if (needsLabels) {
    const planIds = new Set<string>();
    const dishIds = new Set<string>();
    for (const r of rules) {
      for (const c of r.conditions) {
        for (const id of c.valueIds ?? []) (c.field === "dish_plan" ? planIds : dishIds).add(id);
      }
    }
    const [cats, planRows, dishRows] = await Promise.all([
      enabledCategories(db),
      Promise.all(chunks([...planIds]).map((c) => db.select({ id: s.plans.id, name: s.plans.name }).from(s.plans).where(inArray(s.plans.id, c)))).then((r) => r.flat()),
      Promise.all(chunks([...dishIds]).map((c) => db.select({ id: s.dishes.id, name: s.dishes.name }).from(s.dishes).where(inArray(s.dishes.id, c)))).then((r) => r.flat()),
    ]);
    labels = {
      category: Object.fromEntries(cats.map((c) => [c.key, c.label])),
      plan: Object.fromEntries(planRows.map((r) => [r.id, r.name])),
      dish: Object.fromEntries(dishRows.map((r) => [r.id, r.name])),
    };
  }

  return rules.map((r) => ({ publicId: r.publicId, text: ruleText(r as unknown as MealRule, labels) }));
}

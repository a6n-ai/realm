import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { MEAL_RULE_ACTIONS, MEAL_RULE_CONDITIONS, MEAL_RULE_FIELDS, MEAL_RULE_MATCH_MODES, MEAL_RULE_OPERATORS } from "./enums";
import { updatableColumns } from "../columns";

import { mealSizes, plans } from "./catalog";
import { organization } from "./organizations";

/**
 * Configurable meal constraints on a proposed final meal (picks + post-swap category counts). A rule is
 * SCOPE (which orders load it, hence columns) + WHEN (conditions on individual picks) + THEN (an action on how
 * many may match). Not owned here: meal_size_items.max_tu_amount, dish_categories.max_picks_per_tiffin,
 * category_swap_pairs, and the meal-size/plan dish allowlists.
 */
export const mealRuleCondition = sqliteEnum("meal_rule_condition", MEAL_RULE_CONDITIONS);

/** AND / OR across a rule's conditions. Flat by design — no nested expressions. */
export const mealRuleMatchMode = sqliteEnum("meal_rule_match_mode", MEAL_RULE_MATCH_MODES);

export const mealRuleAction = sqliteEnum("meal_rule_action", MEAL_RULE_ACTIONS);

/**
 * Which property of a pick a condition tests.
 *
 * `dish_plan` is the Diet axis: there is no dish.type column — diet is derived
 * through dishes.plan_id -> plans.key. Note this is the DISH's plan, which is
 * not always the ORDER's plan (a non-veg meal size can carry a veg sabzi slot),
 * which is exactly why scope and conditions are separate.
 */
export const mealRuleField = sqliteEnum("meal_rule_field", MEAL_RULE_FIELDS);

export const mealRuleOperator = sqliteEnum("meal_rule_operator", MEAL_RULE_OPERATORS);

export const mealRules = sqliteTable("meal_rules", {
  ...updatableColumns("mlr"),
  /** Admin-facing label, e.g. "One non-veg sabzi". */
  name: text("name"),
  /**
   * Customer-facing explanation, shown in the meal picker and when a pick is
   * refused. NULL = generate one from the rule (lib/menu/meal-rule-text).
   */
  description: text("description"),
  /** SCOPE. NULL = applies to every plan / every meal size. */
  scopePlanId: text("scope_plan_id").references(() => plans.id, { onDelete: "cascade" }),
  scopeMealSizeId: text("scope_meal_size_id").references(() => mealSizes.id, {
    onDelete: "cascade",
  }),
  matchMode: mealRuleMatchMode("match_mode").notNull().default("all"),
  action: mealRuleAction("action").notNull().default("max_qualifying"),
  /** Required by max_qualifying; unused by forbid / cannot_coexist. */
  actionValue: integer("action_value"),
  /** Only orders messages deterministically — evaluation still fails on the first violation. */
  priority: integer("priority").notNull().default(0),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),

  // Legacy single-condition columns; conditions now live in meal_rule_conditions.
  planId: text("plan_id").references(() => plans.id, { onDelete: "cascade" }),
  categoryKey: text("category_key"),
  condition: mealRuleCondition("condition"),
  maxCount: integer("max_count"),

  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [
  index("meal_rules_scope_plan_idx").on(t.scopePlanId),
  index("meal_rules_scope_meal_size_idx").on(t.scopeMealSizeId),
  index("meal_rules_plan_idx").on(t.planId),
]);

/**
 * One WHEN clause. Rows rather than a JSON blob so each predicate can be
 * validated and indexed on its own, and so the admin grid can join to show
 * which rules reference a dish or category.
 *
 * Exactly one value column is populated, per `field`:
 *   dish_plan / dish -> valueIds (plans.id / dishes.id)
 *   category ........ -> valueKeys (dish_categories.key; soft ref, matching the
 *                       existing meal_size_items.category pattern)
 *   dish_name ....... -> valueText
 */
export const mealRuleConditions = sqliteTable("meal_rule_conditions", {
  ...updatableColumns("mrc"),
  ruleId: text("rule_id")
    .notNull()
    .references(() => mealRules.id, { onDelete: "cascade" }),
  field: mealRuleField("field").notNull(),
  operator: mealRuleOperator("operator").notNull(),
  valueIds: text("value_ids", { mode: "json" }).$type<string[]>(),
  valueKeys: text("value_keys", { mode: "json" }).$type<string[]>(),
  valueText: text("value_text"),
  organizationId: text("organization_id").references(() => organization.id),
}, (t) => [index("meal_rule_conditions_rule_idx").on(t.ruleId)]);

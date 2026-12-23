import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { MEAL_RULE_ACTIONS, MEAL_RULE_CONDITIONS, MEAL_RULE_FIELDS, MEAL_RULE_MATCH_MODES, MEAL_RULE_OPERATORS } from "../../schema/enums";
import { plansDef, mealSizesDef } from "./catalog";
import { organizationDef } from "./organizations";



export const mealRulesDef = defineTable(
  "meal_rules",
  {
    ...c.updatable("mlr"),
    publicId: c.alias("public_id", "id"),
    name: c.text("name"),
    description: c.text("description"),
    scopePlanId: c.ref("scope_plan_id").references(() => plansDef.columns.id, { onDelete: "cascade" }),
    scopeMealSizeId: c.ref("scope_meal_size_id").references(() => mealSizesDef.columns.id, {
    onDelete: "cascade",
  }),
    matchMode: c.string("match_mode", 64).$type<(typeof mealRuleMatchMode.enumValues)[number]>().notNull().default("all"),
    action: c.string("action", 64).$type<(typeof mealRuleAction.enumValues)[number]>().notNull().default("max_qualifying"),
    actionValue: c.int("action_value"),
    priority: c.int("priority").notNull().default(0),
    enabled: c.bool("enabled").notNull().default(true),
    planId: c.ref("plan_id").references(() => plansDef.columns.id, { onDelete: "cascade" }),
    categoryKey: c.text("category_key"),
    condition: c.string("condition", 64).$type<(typeof mealRuleCondition.enumValues)[number]>(),
    maxCount: c.int("max_count"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    index("meal_rules_scope_plan_idx").on(t.scopePlanId),
    index("meal_rules_scope_meal_size_idx").on(t.scopeMealSizeId),
    index("meal_rules_plan_idx").on(t.planId),
    check("meal_rules_matchMode_enum", (t) => oneOf(t.matchMode, mealRuleMatchMode.enumValues)),
    check("meal_rules_action_enum", (t) => oneOf(t.action, mealRuleAction.enumValues)),
    check("meal_rules_condition_enum", (t) => oneOf(t.condition, mealRuleCondition.enumValues)),
  ],
);

export const mealRuleConditionsDef = defineTable(
  "meal_rule_conditions",
  {
    ...c.updatable("mrc"),
    publicId: c.alias("public_id", "id"),
    ruleId: c.ref("rule_id"),
    field: c.string("field", 64).$type<(typeof mealRuleField.enumValues)[number]>().notNull(),
    operator: c.string("operator", 64).$type<(typeof mealRuleOperator.enumValues)[number]>().notNull(),
    valueIds: c.json<string[]>("value_ids"),
    valueKeys: c.json<string[]>("value_keys"),
    valueText: c.text("value_text"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
  },
  (t) => [
    index("meal_rule_conditions_rule_idx").on(t.ruleId),
    check("meal_rule_conditions_field_enum", (t) => oneOf(t.field, mealRuleField.enumValues)),
    check("meal_rule_conditions_operator_enum", (t) => oneOf(t.operator, mealRuleOperator.enumValues)),
  ],
);

export const mealRuleCondition = { enumValues: MEAL_RULE_CONDITIONS };
export const mealRuleMatchMode = { enumValues: MEAL_RULE_MATCH_MODES };
export const mealRuleAction = { enumValues: MEAL_RULE_ACTIONS };
export const mealRuleField = { enumValues: MEAL_RULE_FIELDS };
export const mealRuleOperator = { enumValues: MEAL_RULE_OPERATORS };

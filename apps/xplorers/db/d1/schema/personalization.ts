import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";

/** One personalization screen = one question. Asked to customers after signup. */
export const personalizationQuestionType = { enumValues: [
  "single",
  "multi",
  "text",
] } as const;
export type PersonalizationOption = { id: string; label: string };
export type PersonalizationAnswerValue =
  | { kind: "text"; text: string }
  | { kind: "single"; optionId: string }
  | { kind: "multi"; optionIds: string[] };

export const personalizationAnswersDef = defineTable(
  "personalization_answers",
  {
    id: c.id("pna"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id, { onDelete: "cascade" }),
    questionId: c.ref("question_id").notNull().references(() => personalizationQuestionsDef.columns.id, { onDelete: "cascade" }),
    value: c.json<PersonalizationAnswerValue>("value").notNull(),
  },
  (d) => [
    unique("personalization_answers_user_question_uidx").on(d.userId, d.questionId),
    index("personalization_answers_user_idx").on(d.userId),
    index("personalization_answers_question_idx").on(d.questionId),
  ],
);

export const personalizationQuestionsDef = defineTable(
  "personalization_questions",
  {
    id: c.id("pnq"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    prompt: c.text("prompt").notNull(),
    type: c.string("type", 64).$type<"single" | "multi" | "text">().notNull(),
    options: c.json<PersonalizationOption[]>("options").notNull().$defaultFn(() => ([])),
    sortOrder: c.int("sort_order").notNull().default(0),
    required: c.bool("required").notNull().default(true),
    active: c.bool("active").notNull().default(true),
  },
  (d) => [
    check("personalization_questions_type_enum", (t) => oneOf(t.type, ["single","multi","text"])),
    index("personalization_questions_active_sort_idx").on(d.active, d.sortOrder),
    index("personalization_questions_created_idx").on(d.createdAt),
  ],
);

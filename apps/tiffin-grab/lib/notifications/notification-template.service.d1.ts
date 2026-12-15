import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { availableVariables, type AppEvent } from "@/lib/notifications/event-entities";
import { assertValidVars } from "./notification-template.pure";
import { saveEmailTemplate, type SaveEmailTemplateInput } from "./engine/template-routes.d1";

export { assertValidVars, sampleMap, sampleVars } from "./notification-template.pure";

type Locale = "en" | "fr";

export async function listTemplates(db: Db) {
  return db.select().from(s.notificationTemplate);
}

/** Email channel: the shared save path (sanitize, preheader, text, variables, revision check). */
export async function saveTemplateEmail(db: Db, input: SaveEmailTemplateInput & { event: AppEvent }) {
  return saveEmailTemplate(db, input, availableVariables(input.event));
}

export type UpsertInput = { event: AppEvent; channel: "in_app"; locale: Locale; subject: string; body: string; enabled: boolean };

/** In-app channel only; email goes through saveTemplateEmail. */
export async function upsertTemplate(db: Db, input: UpsertInput): Promise<void> {
  if (input.channel !== "in_app") throw new ValidationError("Email templates are saved through saveTemplateEmail");
  assertValidVars(input.event, input.subject);
  if (!input.body) throw new ValidationError("In-app template needs a body");
  assertValidVars(input.event, input.body);
  const values = { event: input.event, channel: input.channel, locale: input.locale, subject: input.subject, body: input.body, html: null, text: null, enabled: input.enabled };
  await db
    .insert(s.notificationTemplate)
    .values(values as never)
    .onConflictDoUpdate({
      target: [s.notificationTemplate.event, s.notificationTemplate.channel, s.notificationTemplate.locale],
      set: { subject: values.subject, body: values.body, html: null, text: null, enabled: values.enabled } as never,
    });
}

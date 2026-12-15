import { ValidationError } from "@foundry/commons";
import { saveEmailTemplate, type SaveEmailTemplateInput } from "@relay/engine";
import { db } from "@/db/client";
import { notificationTemplate } from "@/db/schema";
import { notificationTables } from "@/lib/notifications/tables";
import { availableVariables, type AppEvent } from "@/lib/notifications/event-entities";
import { assertValidVars } from "./notification-template.pure";

export { assertValidVars, sampleMap, sampleVars } from "./notification-template.pure";

type Locale = "en" | "fr";

export async function listTemplates() {
  return db.select().from(notificationTemplate);
}

/** Email channel: the shared relay save path (sanitize, preheader, text, variables, revision check). */
export async function saveTemplateEmail(input: SaveEmailTemplateInput & { event: AppEvent }) {
  return saveEmailTemplate(db, notificationTables, input, availableVariables(input.event));
}

export type UpsertInput = { event: AppEvent; channel: "in_app"; locale: Locale; subject: string; body: string; enabled: boolean };

/** In-app channel only; email goes through saveTemplateEmail. */
export async function upsertTemplate(input: UpsertInput): Promise<void> {
  if (input.channel !== "in_app") throw new ValidationError("Email templates are saved through saveTemplateEmail");
  assertValidVars(input.event, input.subject);
  if (!input.body) throw new ValidationError("In-app template needs a body");
  assertValidVars(input.event, input.body);
  const values = {
    event: input.event,
    channel: input.channel,
    locale: input.locale,
    subject: input.subject,
    body: input.body,
    html: null,
    text: null,
    enabled: input.enabled,
  };
  await db
    .insert(notificationTemplate)
    .values(values)
    .onConflictDoUpdate({
      target: [notificationTemplate.event, notificationTemplate.channel, notificationTemplate.locale],
      set: { subject: values.subject, body: values.body, html: null, text: null, enabled: values.enabled },
    });
}

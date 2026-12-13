import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import type { NotifyEvent } from "./outbox";
import { DEFAULT_TEMPLATES, EVENT_INFO, type EventCategory, sampleValues, type Template, templateProblems, TEMPLATE_VARS } from "./templates";

export type SaveResult = { ok: true } | { ok: false; code: "not_found" } | { ok: false; code: "unknown_variable" | "empty"; unknown: string[] };
export type TemplateRow = { event: NotifyEvent; label: string; category: EventCategory; customised: boolean };

const isEvent = (e: string): e is NotifyEvent => e in EVENT_INFO;

/** What one kitchen's own wording overrides; no row means the built-in text. */
export async function loadTemplates(db: CrmDb, org: string): Promise<Map<string, Template>> {
  const rows = await db.all<{ event: string; subject: string; body: string; details: string | null }>(
    sql`SELECT event, subject, body, details FROM notification_templates WHERE organization_id = ${org}`,
  );
  return new Map(rows.map((r) => [r.event, { subject: r.subject, body: r.body, ...(r.details === null ? {} : { details: r.details }) }]));
}

export function createTemplateService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async list(): Promise<TemplateRow[]> {
      const own = await loadTemplates(db, org);
      return (Object.keys(EVENT_INFO) as NotifyEvent[]).map((event) => ({ event, ...EVENT_INFO[event], customised: own.has(event) }));
    },

    async get(event: string) {
      if (!isEvent(event)) return null;
      const own = (await loadTemplates(db, org)).get(event);
      return {
        event,
        ...EVENT_INFO[event],
        customised: Boolean(own),
        template: { ...DEFAULT_TEMPLATES[event], ...own, details: own?.details ?? DEFAULT_TEMPLATES[event].details ?? "" },
        defaults: DEFAULT_TEMPLATES[event],
        variables: TEMPLATE_VARS[event].map(({ key, label, sample }) => ({ key, label, sample })),
        sample: sampleValues(event),
      };
    },

    async save(event: string, input: Template, actor: Actor): Promise<SaveResult> {
      if (!isEvent(event)) return { ok: false, code: "not_found" };
      const t = { subject: input.subject.trim(), body: input.body.trim(), details: (input.details ?? "").trim() };
      const problems = templateProblems(event, t);
      if (problems.length) return { ok: false, code: problems.every((p) => p === "subject" || p === "body") ? "empty" : "unknown_variable", unknown: problems };
      const at = now();
      await db.run(sql`INSERT INTO notification_templates (id, created_at, created_by, updated_at, updated_by, organization_id, event, subject, body, details)
        VALUES (${newId("ntp")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${event}, ${t.subject}, ${t.body}, ${t.details})
        ON CONFLICT (organization_id, event) DO UPDATE SET subject = excluded.subject, body = excluded.body, details = excluded.details,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
      return { ok: true };
    },

    async reset(event: string): Promise<void> {
      await db.run(sql`DELETE FROM notification_templates WHERE organization_id = ${org} AND event = ${event}`);
    },
  };
}

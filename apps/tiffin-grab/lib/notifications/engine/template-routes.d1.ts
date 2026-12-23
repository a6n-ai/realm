import { prepareEmailContent, saveEmailTemplateSchema, type SaveEmailTemplateInput } from "@relay/engine";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export { saveEmailTemplateSchema, type SaveEmailTemplateInput };

type Result =
  | { revision: number; removed: string[]; lint: ReturnType<typeof prepareEmailContent>["lint"] }
  | { error: string; status: number };

/** Email channel of an event template. One shared save path so every app sanitizes and revision-checks the same way. */
export async function saveEmailTemplate(
  db: Db,
  input: SaveEmailTemplateInput,
  known: readonly string[],
): Promise<Result> {
  const t = s.notificationTemplate;
  const prepared = prepareEmailContent({
    html: input.html,
    preheader: input.preheader,
    subject: input.subject,
    source: input.body,
    known,
  });
  if (prepared.unknownVariables.length) {
    return { error: `Unknown variables: ${prepared.unknownVariables.join(", ")}`, status: 422 };
  }
  const values = {
    subject: input.subject,
    body: input.body,
    html: prepared.html,
    text: prepared.text,
    enabled: input.enabled,
  };
  const rows = await db
    .insert(t)
    .values({
      event: input.event as typeof t.$inferInsert.event,
      channel: "email",
      locale: input.locale as typeof t.$inferInsert.locale,
      ...values,
      revision: 1,
    })
    .onConflictDoUpdate({
      target: [t.event, t.channel, t.locale],
      set: { ...values, revision: sql`${t.revision} + 1`, updatedAt: Date.now() },
      setWhere: eq(t.revision, input.revision),
    })
    .returning({ revision: t.revision });
  if (rows.length === 0) return { error: "This template was changed in another tab — reload to continue", status: 409 };
  return { revision: rows[0]!.revision, removed: prepared.removed, lint: prepared.lint };
}

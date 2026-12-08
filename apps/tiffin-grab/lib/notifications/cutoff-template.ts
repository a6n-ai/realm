import { render } from "react-email";
import type { Tx } from "@/db/client";
import { notificationTemplate } from "@/db/schema";
import { TEMPLATES } from "@/emails/transactional";

/**
 * Inserts the cutoff_changed email and in-app rows when missing; never overwrites staff edits. The engine drops a
 * notice that has no template row, and no deploy step seeds one.
 */
export async function ensureCutoffTemplates(tx: Tx): Promise<void> {
  const t = TEMPLATES.find((x) => x.event === "cutoff_changed")!;
  const html = await render(t.element);
  const text = await render(t.element, { plainText: true });
  const base = { event: "cutoff_changed" as never, locale: "en" as const, enabled: true };
  await tx
    .insert(notificationTemplate)
    .values([
      { ...base, channel: "email" as const, subject: t.subject, body: html, html, text },
      { ...base, channel: "in_app" as const, subject: t.inApp!.subject, body: t.inApp!.body },
    ])
    .onConflictDoNothing({ target: [notificationTemplate.event, notificationTemplate.channel, notificationTemplate.locale] });
}

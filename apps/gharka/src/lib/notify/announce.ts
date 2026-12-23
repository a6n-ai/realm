import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Mailer } from "../mail/mailer";
import { notifyEngine } from "./engine";
import type { AnnounceInput } from "./schemas";

// D1 takes at most 100 statements in a batch.
const CHUNK = 90;
const DAY_MS = 86_400_000;

/**
 * One notice for everyone in the kitchen's bell, and optionally an email to each customer with an address.
 * The bell row is one row for all; an account made after it was sent does not see it. Each email has its own key, so a repeat
 * of a chunk that already landed queues nothing twice.
 */
export async function sendAnnouncement(db: CrmDb, mailer: Mailer | null, org: string, input: AnnounceInput, now = Date.now()) {
  const email = input.email && mailer !== null;
  const people = email ? await db.all<{ id: string }>(sql`SELECT id FROM customers WHERE organization_id = ${org} AND coalesce(email, '') <> ''`) : [];
  const engine = notifyEngine(db, { mailer: mailer ?? undefined, now: () => now });
  const plan = await engine.announce({
    tenant: org,
    event: "announcement",
    idempotencyKey: newId("anc"),
    title: input.title,
    body: input.body,
    link: input.link,
    expiresAt: input.days ? now + input.days * DAY_MS : null,
    vars: { title: input.title, body: input.body },
    emailRecipients: people,
    channels: email ? ["in_app", "email"] : ["in_app"],
  });
  for (let i = 0; i < plan.statements.length; i += CHUNK) await atomic(db, () => plan.statements.slice(i, i + CHUNK));
  await plan.afterCommit();
  return { bell: plan.inAppIncluded, emails: plan.emailIncluded ? people.length : 0 };
}

import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../../db/client";
import type { SuppressionClient } from "../../notify/suppressions";

export type Marketing = { on: boolean; locked: "unsubscribe" | "bounce" | "complaint" | "kitchen" | null };

// `email` must come from the session: whoever holds it can read and change this.
export async function marketingState(client: SuppressionClient, email: string): Promise<Marketing> {
  const key = email.trim().toLowerCase();
  const { rows } = await client.listSuppressions({ search: key, sort: "time", dir: "desc", offset: 0, limit: 500 });
  // Relay's search matches substrings, so only the exact address counts.
  const mine = rows.filter((r) => r.email.toLowerCase() === key);
  const stops = (r: (typeof mine)[number]) => r.stream === null || r.stream === "marketing";
  const blocks = mine.filter(stops);
  // Relay keeps one manual row per address and widens it on a second write: one for another stream would end up blocking order mail.
  const other = mine.find((r) => (r.reason === "manual" ? r.stream !== "marketing" : stops(r)));
  // Staff and the switch write the same manual block; Relay marks the staff one.
  const byStaff = blocks.some((r) => r.reason === "manual" && r.source === "admin");
  return { on: blocks.length === 0, locked: other ? (other.reason === "manual" ? "kitchen" : other.reason) : byStaff ? "kitchen" : null };
}

/** Lifts only the customer's own block: a bounce, complaint, unsubscribe, all-mail or staff block stays. */
export async function setMarketing(client: SuppressionClient, email: string, on: boolean, log: (action: MailAction) => Promise<unknown>): Promise<Marketing> {
  const now = await marketingState(client, email);
  if (now.on === on || now.locked) return now;
  const key = email.trim().toLowerCase();
  if (on) await client.removeSuppression({ email: key, reason: "manual" });
  else await client.suppress({ email: key, reason: "manual", stream: "marketing" });
  await log(on ? "marketing.on" : "marketing.off");
  return { on, locked: null };
}

export type MailAction = "marketing.on" | "marketing.off" | "marketing.staff_block" | "marketing.staff_unblock";

/** Gharka's own record of who turned an address's marketing mail on or off; Relay decides what is blocked. */
export async function logMail(db: CrmDb, org: string, userId: string, email: string, action: MailAction) {
  const at = Date.now();
  await db.run(sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target)
    VALUES (${newId("aud")}, ${at}, ${userId}, ${org}, ${action}, ${userId}, ${email.trim().toLowerCase()})`);
}

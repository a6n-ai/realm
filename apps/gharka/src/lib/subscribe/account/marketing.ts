import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../../db/client";
import type { SuppressionClient } from "../../notify/suppressions";

export type Marketing = { on: boolean; locked: "unsubscribe" | "bounce" | "complaint" | "kitchen" | null };

// Relay and Gharka read different clocks.
const SKEW = 60_000;

/** When the customer last switched mail off here, and how to note that they just did. */
export type OwnOff = { at: number | null; record(): Promise<unknown> };

// `email` must come from the session: whoever holds it can read and change this.
export async function marketingState(client: SuppressionClient, email: string, offAt: number | null): Promise<Marketing> {
  const key = email.trim().toLowerCase();
  const { rows } = await client.listSuppressions({ search: key, sort: "time", dir: "desc", offset: 0, limit: 500 });
  // Relay's search matches substrings, so only the exact address counts.
  const mine = rows.filter((r) => r.email.toLowerCase() === key);
  const stops = (r: (typeof mine)[number]) => r.stream === null || r.stream === "marketing";
  const blocks = mine.filter(stops);
  // Relay keeps one manual row per address and widens it on a second write: one for another stream would end up blocking order mail.
  const other = mine.find((r) => (r.reason === "manual" ? r.stream !== "marketing" : stops(r)));
  // Staff block with the same row the switch writes: one newer than the customer's own "off" is not theirs.
  const byStaff = blocks.some((r) => r.reason === "manual" && (offAt === null || r.createdAt > offAt + SKEW));
  return { on: blocks.length === 0, locked: other ? (other.reason === "manual" ? "kitchen" : other.reason) : byStaff ? "kitchen" : null };
}

/** Lifts only the customer's own block: a bounce, complaint, unsubscribe, all-mail or staff block stays. */
export async function setMarketing(client: SuppressionClient, email: string, on: boolean, own: OwnOff): Promise<Marketing> {
  const now = await marketingState(client, email, own.at);
  if (now.on === on || now.locked) return now;
  const key = email.trim().toLowerCase();
  if (on) await client.removeSuppression({ email: key, reason: "manual" });
  else {
    await client.suppress({ email: key, reason: "manual", stream: "marketing" });
    await own.record();
  }
  return { on, locked: null };
}

export async function lastMarketingOff(db: CrmDb, org: string, email: string): Promise<number | null> {
  const [row] = await db.all<{ at: number | null }>(sql`SELECT max(created_at) AS at FROM audit_log
    WHERE organization_id = ${org} AND action = 'marketing.off' AND target = ${email.trim().toLowerCase()}`);
  return row?.at ?? null;
}

export async function recordMarketingOff(db: CrmDb, org: string, userId: string, email: string, at = Date.now()) {
  await db.run(sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target)
    VALUES (${newId("aud")}, ${at}, ${userId}, ${org}, 'marketing.off', ${userId}, ${email.trim().toLowerCase()})`);
}

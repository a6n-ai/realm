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
  return { on: blocks.length === 0, locked: other ? (other.reason === "manual" ? "kitchen" : other.reason) : null };
}

/** Lifts only a manual marketing block: a bounce, complaint, unsubscribe or all-mail block stays. */
export async function setMarketing(client: SuppressionClient, email: string, on: boolean): Promise<Marketing> {
  const now = await marketingState(client, email);
  if (now.on === on || now.locked) return now;
  const key = email.trim().toLowerCase();
  if (on) await client.removeSuppression({ email: key, reason: "manual" });
  else await client.suppress({ email: key, reason: "manual", stream: "marketing" });
  return { on, locked: null };
}

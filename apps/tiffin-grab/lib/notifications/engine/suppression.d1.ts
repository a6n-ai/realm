import { normalizeAddress } from "@foundry/commons";
import { suppressionKind, type Channel, type SuppressionScope } from "@relay/engine";
import { and, eq, inArray, not, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { canClearSuppression, isEmailAddress } from "./suppression.pure";

export { canClearSuppression, suppressionKind, type SuppressionScope };

type SuppressionSource = "link" | "one-click" | "admin";
type Outcome = { ok: true } | { error: string; status: number };

// SQL twins of suppressionKind, so the check and the write are one statement.
const recipientDecision = (reason: AnyColumn): SQL =>
  sql`(lower(${reason}) like '%unsubscribe%' or lower(${reason}) like '%stop%')`;
const clearable = (reason: AnyColumn): SQL =>
  sql`(not ${recipientDecision(reason)} and (${reason} = 'manual' or lower(${reason}) like '%complaint%' or lower(${reason}) like '%bounce%' or lower(${reason}) like '%undeliverable%'))`;

// A repeat opt-out is a no-op for attribution: keep the campaign and source of the first one.
const keepFirst = (reason: AnyColumn, existing: AnyColumn, next: string | null): SQL =>
  sql`case when ${recipientDecision(reason)} then ${existing} else ${next} end`;

/**
 * Record a bounce, complaint, unsubscribe or manual block. Idempotent.
 *
 * `scope` defaults to "all" — the conservative direction. A caller that means
 * "marketing only" has to say so, because getting it backwards silently
 * suppresses receipts.
 */
export async function suppress(
  db: Db,
  input: { address: string; channel: Channel; reason: string; scope?: SuppressionScope; campaignId?: string; source?: SuppressionSource },
): Promise<void> {
  const m = s.messageSuppression;
  await db
    .insert(m)
    .values({
      address: normalizeAddress(input.address),
      channel: input.channel,
      scope: input.scope ?? "all",
      reason: input.reason,
      campaignId: input.campaignId ?? null,
      source: input.source ?? null,
    })
    .onConflictDoUpdate({
      target: [m.address, m.channel, m.scope],
      set:
        suppressionKind(input.reason) === "unsubscribe"
          ? {
              reason: input.reason,
              campaignId: keepFirst(m.reason, m.campaignId, input.campaignId ?? null),
              source: keepFirst(m.reason, m.source, input.source ?? null),
            }
          : { reason: input.reason, campaignId: input.campaignId ?? null, source: input.source ?? null },
      // A recipient's own opt-out is never relabelled by a later bounce, carrier or staff write.
      setWhere:
        suppressionKind(input.reason) === "unsubscribe"
          ? undefined
          : not(recipientDecision(m.reason)),
    });
}

/**
 * Every suppression row for any of `addresses`, for callers that resolve many
 * recipients at once (enqueueMany) and filter by scope in memory.
 */
export async function suppressionRowsFor(
  db: Db,
  addresses: string[],
): Promise<{ address: string; channel: Channel; scope: SuppressionScope }[]> {
  const normalized = [...new Set(addresses.filter(Boolean).map(normalizeAddress))];
  if (normalized.length === 0) return [];
  const m = s.messageSuppression;
  const where =
    normalized.length <= 90
      ? inArray(m.address, normalized)
      : sql`${m.address} in (select value from json_each(${JSON.stringify(normalized)}))`;
  const rows = await db
    .select({ address: m.address, channel: m.channel, scope: m.scope })
    .from(m)
    .where(where);
  return rows as { address: string; channel: Channel; scope: SuppressionScope }[];
}

export async function clearSuppression(db: Db, publicId: string): Promise<Outcome> {
  const m = s.messageSuppression;
  // One conditional delete: the reason is checked by the statement that removes the row, so an
  // unsubscribe arriving between a read and a delete can never be wiped.
  const deleted = await db
    .delete(m)
    .where(and(eq(m.id, publicId), clearable(m.reason)))
    .returning({ id: m.id });
  if (deleted.length) return { ok: true } as const;
  const [row] = await db.select({ id: m.id }).from(m).where(eq(m.id, publicId)).limit(1);
  if (!row) return { error: "Not found", status: 404 } as const;
  return {
    error: "This block can't be cleared here. An opt-out can only be reversed by the recipient.",
    status: 409,
  } as const;
}

const PHONE_RE = /^\+?[0-9]{7,15}$/;

export async function suppressManually(
  db: Db,
  input: { address: string; channel: Channel },
): Promise<Outcome> {
  const address = input.address.trim();
  if (input.channel === "email" ? !isEmailAddress(address) : !PHONE_RE.test(address.replace(/[\s()-]/g, ""))) {
    return {
      error: input.channel === "email" ? "Enter a valid email address" : "Enter a valid phone number",
      status: 422,
    } as const;
  }
  // Insert-only: overwriting would relabel a recipient's unsubscribe as "manual", which an admin could then clear.
  await db
    .insert(s.messageSuppression)
    .values({ address: normalizeAddress(address), channel: input.channel, scope: "marketing", reason: "manual", source: "admin" })
    .onConflictDoNothing();
  return { ok: true } as const;
}

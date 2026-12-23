import { normalizeAddress } from "@foundry/commons";
import {
  buildResubscribeUrl,
  buildUnsubscribeUrl,
  listUnsubscribeHeaders,
  verifyResubscribeToken,
  verifyUnsubscribeToken,
  type Channel,
} from "@relay/engine";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit } from "@/lib/menu/batch.d1";
import { suppress } from "./suppression.d1";
import { buildOneClickUnsubscribeUrl, signUnsubscribeToken } from "./unsubscribe.pure";

export {
  buildOneClickUnsubscribeUrl,
  buildResubscribeUrl,
  buildUnsubscribeUrl,
  listUnsubscribeHeaders,
  signUnsubscribeToken,
  verifyResubscribeToken,
  verifyUnsubscribeToken,
};

/**
 * Apply an unsubscribe. Idempotent, works for a logged-out guest (the token IS
 * the auth), and scoped to MARKETING only — a receipt for an order the person
 * actually placed is still owed to them, and withholding it is the wrong kind
 * of compliance.
 *
 * Also stamps every contact_list_member row for the address so a later import
 * of the same list cannot silently resurrect them.
 */
export async function handleUnsubscribe(
  db: Db,
  input: { address: string | null; token: string | null; secret: string; channel?: Channel; campaignId?: string; source?: "link" | "one-click" },
): Promise<void> {
  const { address, token, secret } = input;
  if (!address || !token || !verifyUnsubscribeToken(secret, address, token)) return;

  const normalized = normalizeAddress(address);
  const channel: Channel = input.channel ?? (normalized.includes("@") ? "email" : "sms");

  await suppress(db, {
    address: normalized,
    channel,
    reason: "unsubscribe",
    scope: "marketing",
    campaignId: input.campaignId,
    source: input.source ?? "link",
  });

  const column = channel === "email" ? s.contactListMember.email : s.contactListMember.phone;
  await db
    .update(s.contactListMember)
    .set({ unsubscribedAt: Date.now() })
    .where(and(eq(column, normalized), isNull(s.contactListMember.unsubscribedAt)));
}

/**
 * Undo an unsubscribe. Only the marketing-scope row goes: a bounce or
 * complaint is scope "all" and stays, since re-subscribing cannot make a dead
 * or hostile address safe to mail. Returns false on a bad token.
 */
export async function handleResubscribe(
  db: Db,
  input: { address: string | null; token: string | null; secret: string },
): Promise<boolean> {
  const { address, token, secret } = input;
  if (!address || !token || !verifyResubscribeToken(secret, address, token)) return false;
  const normalized = normalizeAddress(address);
  const column = normalized.includes("@") ? s.contactListMember.email : s.contactListMember.phone;
  await commit(
    db,
    [
      db.delete(s.messageSuppression).where(and(eq(s.messageSuppression.address, normalized), eq(s.messageSuppression.scope, "marketing"))),
      db.update(s.contactListMember).set({ unsubscribedAt: null }).where(eq(column, normalized)),
    ],
    () => new Error("unreachable"),
  );
  return true;
}

// D1 sibling of apply-unsubscribe.ts. The token is the auth; the response is identical whether or not the token or address is valid.
// Relay owns the suppression lists, so the local engine row (handleUnsubscribe) is dropped: the only write is the block queued for Relay.
// An address that is not an email has nothing Relay could block, so it is reported as not applied (the PG code recorded it locally).
// The campaign label comes from `campaignFor` (Relay's campaign, injected); an unknown or absent campaign queues the block without one.
import { verifyUnsubscribeToken } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import { commit, type AuditHook } from "@/lib/menu/batch.d1";
import { queueBlockStmt } from "@/lib/relay/blocks.d1";

export type UnsubscribeEffects = {
  /** null when no unsubscribe secret is configured. */
  secret: string | null;
  campaignFor?(campaignId: string): Promise<{ ref: string; name: string } | null>;
  signal?: () => Promise<void>;
  audit?: AuditHook;
  now?: number;
};

export async function applyUnsubscribe(db: Db, url: URL, source: "link" | "one-click", fx: UnsubscribeEffects): Promise<{ applied: boolean; address: string | null }> {
  if (!fx.secret) return { applied: false, address: null };
  const address = url.searchParams.get("address");
  const token = url.searchParams.get("token");
  const campaignId = url.searchParams.get("campaignId");
  if (!address || !token || !verifyUnsubscribeToken(fx.secret, address, token)) return { applied: false, address: null };
  if (!address.includes("@")) return { applied: false, address: null };
  const from = campaignId && /^\d{1,18}$/.test(campaignId) ? await fx.campaignFor?.(campaignId) : null;
  await commit(db, [queueBlockStmt({ email: address, reason: "unsubscribe", stream: "marketing", source, campaignRef: from?.ref ?? null, campaignName: from?.name ?? null, createdAt: fx.now ?? Date.now() })], () => new Error("unreachable"));
  await fx.signal?.();
  await fx.audit?.({ entity: "email_block", entityPublicId: address.trim().toLowerCase(), operation: "create", changes: { by: "customer" } });
  return { applied: true, address };
}

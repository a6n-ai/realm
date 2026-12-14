import { handleUnsubscribe, verifyUnsubscribeToken } from "@relay/engine";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { campaign } from "@/db/schema";
import { queueBlock } from "@/lib/relay/blocks";
import { auditEmailBlock } from "./block-audit";
import { unsubscribeSecret } from "@/lib/runtime/env";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
import { notificationTables } from "@/lib/notifications/tables";

/**
 * One-click unsubscribe: the token is the auth. The response is identical whether or not the token or address is valid,
 * so it cannot test membership; `applied` is for the page only.
 * Outside route.ts because Next rejects extra exports there.
 */
export async function applyUnsubscribe(
  url: URL,
  source: "link" | "one-click",
): Promise<{ applied: boolean; address: string | null }> {
  const secret = unsubscribeSecret();
  if (!secret) return { applied: false, address: null };
  const address = url.searchParams.get("address");
  const token = url.searchParams.get("token");
  const campaignIdParam = url.searchParams.get("campaignId");
  const campaignId = campaignIdParam && /^\d{1,18}$/.test(campaignIdParam) ? BigInt(campaignIdParam) : undefined;
  if (!address || !token || !verifyUnsubscribeToken(secret, address, token)) return { applied: false, address: null };
  // The local row and the event bound for Relay commit together, so neither can exist without the other.
  await db.transaction(async (tx) => {
    await handleUnsubscribe(tx as unknown as typeof db, notificationTables, { address, token, secret, campaignId, source });
    if (!address.includes("@")) return;
    const [from] = campaignId
      ? await tx.select({ publicId: campaign.publicId, name: campaign.name }).from(campaign).where(eq(campaign.id, campaignId))
      : [];
    await queueBlock(tx, {
      email: address,
      reason: "unsubscribe",
      stream: "marketing",
      source,
      campaignRef: from?.publicId ?? null,
      campaignName: from?.name ?? null,
      createdAt: Date.now(),
    });
  });
  await signalOutbox();
  if (address.includes("@")) await auditEmailBlock(address, "create", "customer");
  return { applied: true, address };
}

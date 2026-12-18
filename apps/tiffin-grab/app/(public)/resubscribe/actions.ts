"use server";

import { createLogger } from "@foundry/commons/logger";
import { verifyResubscribeToken } from "@relay/engine";
import { db } from "@/db/d1/client";
import { auditEmailBlock } from "@/lib/notifications/block-audit";
import { campaignConfig as campaignConfigD1 } from "@/lib/notifications/campaign-config.d1";
import { handleResubscribe } from "@/lib/notifications/engine/unsubscribe.d1";
import { pushBlocks } from "@/lib/wire/relay-runtime.d1";
import { relayRpc } from "@/lib/relay/client";
import { emailViaRelay, notifyFrom, unsubscribeSecret } from "@/lib/runtime/env";

const log = createLogger("resubscribe");

export async function confirmResubscribe(address: string, token: string): Promise<"done" | "invalid" | "unavailable"> {
  const secret = unsubscribeSecret();
  if (!secret || !address || !token || !verifyResubscribeToken(secret, address, token)) return "invalid";
  // Relay holds email blocks only.
  if (emailViaRelay() && address.includes("@")) {
    try {
      // A block still queued would put back what Relay removes here.
      if ((await pushBlocks()).pending) return "unavailable";
      const from = (await campaignConfigD1(db))?.sender.email ?? notifyFrom().email;
      await relayRpc().resubscribe({ email: address.trim().toLowerCase(), from });
    } catch {
      // The error is not logged: it can carry the address.
      log.warn("relay re-subscribe failed");
      return "unavailable";
    }
  }
  if (!(await handleResubscribe(db, { address, token, secret }))) return "invalid";
  if (address.includes("@")) await auditEmailBlock(address, "delete", "customer");
  return "done";
}

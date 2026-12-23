"use server";

import { buildResubscribeUrl } from "@relay/engine";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { getSession } from "@/lib/auth/session.d1";
import { campaignBaseUrl, unsubscribeSecret } from "@/lib/runtime/env";

const log = createLogger("resubscribe");

/** Signed link an admin sends to someone who unsubscribed and wants mail again. */
export async function resubscribeLink(address: string): Promise<ActionResult<{ url: string }>> {
  return staffAction({ guard: { notification: ["write"] } }, async () => {
    const secret = unsubscribeSecret();
    const base = campaignBaseUrl();
    if (!secret || !base) throw new ValidationError("UNSUBSCRIBE_SECRET and SITE_URL must be set");
    // Whoever holds the link can confirm it, staff included — so record who issued it.
    log.info({ actorId: (await getSession())?.user?.id ?? null, domain: address.split("@")[1] ?? null }, "re-subscribe link issued");
    return { url: buildResubscribeUrl(base, secret, address) };
  });
}

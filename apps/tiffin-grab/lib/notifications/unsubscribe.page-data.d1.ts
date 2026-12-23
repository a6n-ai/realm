import type { Db } from "@/db/d1/client";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { applyUnsubscribe } from "@/lib/notifications/apply-unsubscribe.d1";
import { unsubscribeSecret } from "@/lib/runtime/env";


/**
 * Applies the link: the same handler as the API route. A no-op on a bad or missing token, and the page says the same either way, so it
 * cannot test whether an address is on the list. `address` comes back only for a valid signed link: the recipient's own.
 * shortcut: no outbox signal; the queued block drains on the next tick, and the campaign label is not looked up (campaigns live in Relay).
 */
export function unsubscribePageDataD1(db: Db, params: UnsubscribeParams) {
  const url = new URL("https://placeholder.invalid/unsubscribe");
  if (params.address) url.searchParams.set("address", params.address);
  if (params.token) url.searchParams.set("token", params.token);
  if (params.campaignId) url.searchParams.set("campaignId", params.campaignId);
  return applyUnsubscribe(db, url, "link", { secret: unsubscribeSecret() ?? null, audit: (e) => recordAuditD1(db, { ...e, createdBy: null }) });
}

export type UnsubscribeParams = { address?: string; token?: string; campaignId?: string };

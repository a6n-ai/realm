import { createHmac } from "node:crypto";
import { normalizeAddress } from "@foundry/commons";
import { buildUnsubscribeUrl } from "@relay/engine";

/**
 * HMAC-signed, stateless unsubscribe token — no DB lookup to issue or verify.
 */
export function signUnsubscribeToken(secret: string, address: string): string {
  return createHmac("sha256", secret).update(normalizeAddress(address)).digest("hex");
}

/**
 * RFC 8058 one-click target for the List-Unsubscribe header. Mail clients POST
 * to it with no user present, so it must be the API route, not the page.
 */
export function buildOneClickUnsubscribeUrl(baseUrl: string, secret: string, address: string, campaignId?: string): string {
  const url = new URL(buildUnsubscribeUrl(baseUrl, secret, address, campaignId as unknown as bigint));
  url.pathname = "/api/unsubscribe";
  return url.toString();
}

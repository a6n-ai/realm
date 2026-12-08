import { applyUnsubscribe } from "@/lib/notifications/apply-unsubscribe";

export type UnsubscribeParams = { address?: string; token?: string; campaignId?: string };

/**
 * Applies the link: the same handler as the API route. It is a no-op on a bad or missing token, and the page
 * says the same thing either way, so it cannot be used to test whether an address is on the list.
 * `address` comes back only for a valid signed link: the recipient's own.
 */
export function unsubscribePageData(params: UnsubscribeParams) {
  const url = new URL("https://placeholder.invalid/unsubscribe");
  if (params.address) url.searchParams.set("address", params.address);
  if (params.token) url.searchParams.set("token", params.token);
  if (params.campaignId) url.searchParams.set("campaignId", params.campaignId);
  return applyUnsubscribe(url, "link");
}

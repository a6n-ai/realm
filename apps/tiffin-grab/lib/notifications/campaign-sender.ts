import { BRAND_NAME, SITES, type Brand } from "@/lib/brand";
import { notifyFrom } from "@/lib/runtime/env";

/**
 * The From a campaign's brand overrides; undefined means the campaign sender. TiffinGrab's brand sender is the order mail
 * address, so it never applies. The name also signs the unsubscribe footer, so it names the business behind the brand.
 */
export const campaignSender = (brand: unknown) => {
  if (typeof brand !== "string" || brand === "tiffingrab" || !(SITES as readonly string[]).includes(brand)) return undefined;
  const from = notifyFrom(brand as Brand);
  return from && { ...from, name: `${from.name} by ${BRAND_NAME}` };
};

export const campaignIdFromReferer = (referer: string | null) => referer?.match(/\/dashboard\/notifications\/campaigns\/([^/?#]+)/)?.[1] ?? null;

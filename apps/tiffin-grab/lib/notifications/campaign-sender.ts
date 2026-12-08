import { SITES, type Brand } from "@/lib/brand";
import { notifyFrom } from "@/lib/runtime/env";

/** The From a campaign's brand overrides; undefined means the campaign sender. TiffinGrab's brand sender is the order mail address, so it never applies. */
export const campaignSender = (brand: unknown) =>
  typeof brand === "string" && brand !== "tiffingrab" && (SITES as readonly string[]).includes(brand) ? notifyFrom(brand as Brand) : undefined;

export const campaignIdFromReferer = (referer: string | null) => referer?.match(/\/dashboard\/notifications\/campaigns\/([^/?#]+)/)?.[1] ?? null;

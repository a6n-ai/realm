import { getGoogleReviewsConfig, writeReviewUrl } from "@foundry/google-reviews";
import type { Db } from "@/db/d1/client";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config.d1";

export async function reviewsPageDataD1(db: Db) {
  const [summary, cfg] = await Promise.all([reviewsD1(db).summaryOrNull("tiffingrab"), getGoogleReviewsConfig(integrationsConfigReadStore(db))]);
  // Not connected (or Google returned nothing): the page does not exist, same as every other review spot.
  if (!summary || summary.reviews.length === 0) return null;
  const writeUrl = cfg.installed && cfg.placeId ? writeReviewUrl(cfg.placeId) : null;
  return { summary, writeUrl };
}

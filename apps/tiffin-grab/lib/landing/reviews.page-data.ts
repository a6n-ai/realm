import { getGoogleReviewsConfig, writeReviewUrl } from "@foundry/google-reviews";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config";
import { summaryOrNull } from "@/lib/landing/reviews";


export async function reviewsPageData() {
  const [summary, cfg] = await Promise.all([
    summaryOrNull("tiffingrab"),
    getGoogleReviewsConfig(integrationsConfigReadStore),
  ]);
  // Not connected (or Google returned nothing): the page does not exist, same as every other review spot.
  if (!summary || summary.reviews.length === 0) return null;
  const writeUrl = cfg.installed && cfg.placeId ? writeReviewUrl(cfg.placeId) : null;
  return { summary, writeUrl };
}

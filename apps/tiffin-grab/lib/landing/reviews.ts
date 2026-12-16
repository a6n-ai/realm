import { getGoogleReviewsConfig } from "@foundry/google-reviews";
import { googleConnection } from "@/lib/google/config";
import { fetchPlaceSummary } from "@/lib/google/places";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { acquireLease, readLeaseValue, writeLeaseValue } from "@/lib/runtime/lease";
import { reviewsWith } from "./reviews-core";

export const { storeReviewsSummary, cachedReviewsSummary, reviewsAccess, reviewsConnected, summaryOrNull } = reviewsWith({
  readLeaseValue,
  writeLeaseValue,
  acquireLease,
  fetchPlaceSummary,
  config: (site) => getGoogleReviewsConfig(siteConfigStore(integrationsConfigReadStore, site)),
  access: () => googleConnection.configured().catch(() => false),
});

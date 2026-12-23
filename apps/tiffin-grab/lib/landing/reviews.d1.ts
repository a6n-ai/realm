import { getGoogleReviewsConfig } from "@foundry/google-reviews";
import type { Db } from "@/db/d1/client";
import { googleConnectionD1 } from "@/lib/google/config.d1";
import { fetchPlaceSummaryWith } from "@/lib/google/places-core";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { acquireLease, readLeaseValue, writeLeaseValue } from "@/lib/runtime/lease.d1";
import { reviewsWith } from "./reviews-core";

/** The Google reviews reads on D1: the refresh lease caps Places spend to one call a day, same as the Postgres side. */
export function reviewsD1(db: Db) {
  const google = googleConnectionD1(db);
  return reviewsWith({
    readLeaseValue,
    writeLeaseValue,
    acquireLease,
    fetchPlaceSummary: (placeId) => fetchPlaceSummaryWith(google, placeId),
    config: (site) => getGoogleReviewsConfig(siteConfigStore(integrationsConfigReadStore(db), site)),
    access: () => google.configured().catch(() => false),
  });
}

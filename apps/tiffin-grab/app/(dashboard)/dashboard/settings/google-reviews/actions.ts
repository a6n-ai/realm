"use server";

import { ValidationError } from "@foundry/commons";
import { getGoogleReviewsConfig, setGoogleReviewsConfig } from "@foundry/google-reviews";
import { fetchPlaceSummary } from "@/lib/google/places";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { integrationsConfigStore } from "@/lib/wire/settings-misc.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { parseSite } from "@/lib/brand";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";
import { revalidatePublicSite } from "@/lib/wire/site-audit.d1";
import { db } from "@/db/d1/client";
import { reviewsD1 } from "@/lib/landing/reviews.d1";

const storeReviewsSummary = (placeId: string, summary: Parameters<ReturnType<typeof reviewsD1>["storeReviewsSummary"]>[1]) => reviewsD1(db).storeReviewsSummary(placeId, summary);

export async function saveGoogleReviewsPlaceId(placeId: string, siteKey?: string): Promise<ActionResult<{ rating: number; total: number }>> {
  return staffAction(
    { guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/google-reviews", "/dashboard/settings/integrations"] },
    async () => {
      const site = parseSite(siteKey);
      const store = siteConfigStore(integrationsConfigStore, site);
      if (!placeId) throw new ValidationError("Enter a Google Place ID");

      const current = await getGoogleReviewsConfig(store);
      if (!current.installed) throw new ValidationError("Google Reviews is not installed. Add it in Settings > Integrations.");

      const summary = await fetchPlaceSummary(placeId);
      if (!summary) {
        throw new ValidationError("Google returned nothing for that Place ID. Check the ID and the Google connection.");
      }

      await setGoogleReviewsConfig(store, { ...current, placeId });
      await storeReviewsSummary(placeId, summary);

      await recordAudit({
        entity: "integrations",
        entityPublicId: "googleReviews",
        operation: "update",
        changes: { _action: "google_reviews_place_id", site, placeId },
        createdBy: await currentUserId(),
      });

      revalidatePublicSite();

      return { rating: summary.rating, total: summary.total };
    },
  );
}

import type { ReviewsSummary } from "@foundry/google-reviews";
import { googleConnection } from "./config";
import { fetchPlaceSummaryWith } from "./places-core";

/** One billed Places call as the connected Google project. Callers hold the spend cap (see cachedReviewsSummary). */
export const fetchPlaceSummary = (placeId: string): Promise<ReviewsSummary | null> => fetchPlaceSummaryWith(googleConnection, placeId);

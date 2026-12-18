import type { ReviewsSummary } from "@foundry/google-reviews";
import { db } from "@/db/d1/client";
import { googleConnectionD1 } from "./config.d1";
import { fetchPlaceSummaryWith } from "./places-core";

/** One billed Places call as the connected Google project. Callers hold the spend cap (see cachedReviewsSummary). */
export const fetchPlaceSummary = (placeId: string): Promise<ReviewsSummary | null> => fetchPlaceSummaryWith(googleConnectionD1(db), placeId);

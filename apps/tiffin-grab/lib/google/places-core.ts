import { ValidationError } from "@foundry/commons";
import { mapPlaceDetails, type ReviewsSummary } from "@foundry/google-reviews";
import type { createGoogleConnection } from "./connection";
import { fetchAccessToken } from "./token";

// The fields mapPlaceDetails reads; the package does not export its mask.
const FIELD_MASK = "rating,userRatingCount,googleMapsUri,reviews";

/** One billed Places call as the connected Google project. Callers hold the spend cap (see cachedReviewsSummary). */
export async function fetchPlaceSummaryWith(connection: Pick<ReturnType<typeof createGoogleConnection>, "account">, placeId: string): Promise<ReviewsSummary | null> {
  const account = await connection.account();
  if (!account) return null;
  const token = await fetchAccessToken(account, ["https://www.googleapis.com/auth/cloud-platform"]);
  let res: Response;
  try {
    // No cache options on purpose: Next skips its data cache here, and `cache: "no-store"` would make dynamic="error" pages throw.
    res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: { Authorization: `Bearer ${token}`, "X-Goog-User-Project": account.projectId, "X-Goog-FieldMask": FIELD_MASK },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ValidationError("Could not reach Google. Try again.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw new ValidationError(`Google Places refused the request: ${body?.error?.message ?? `HTTP ${res.status}`}`);
  }
  return mapPlaceDetails(body);
}

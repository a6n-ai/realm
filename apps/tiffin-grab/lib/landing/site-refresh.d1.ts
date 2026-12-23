import type { Db } from "@/db/d1/client";
import { computeSiteNextAtD1, loadWindowEdgesD1 } from "@/lib/landing/site-boundaries.d1";
import { lastBoundary } from "@/lib/landing/site-boundaries.pure";
import { publicSiteState as marker, revalidateSitePaths } from "@/lib/landing/site-state";
import { scheduleSiteRefreshWake } from "@/lib/runtime/workflow-wake";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

// Isolates may still serve a stale L1 copy (<= 60 s) when an admin edit regenerates the pages, so one
// follow-up revalidation runs once the edit is this old.
const FOLLOW_UP_AFTER_MS = 90_000;

export async function runSiteRefreshD1(db: Db) {
  const now = Date.now();
  const { timezone } = await getAppSettingsD1(db);
  const boundary = lastBoundary(now, timezone, await loadWindowEdgesD1(db, now, timezone));
  const [last, requestedAt, followedUp] = await Promise.all(["last-boundary", "requested-at", "followed-up"].map(async (k) => (await marker.get<number>(k))?.value));
  const revalidated = last == null || last < boundary;
  const followUp = requestedAt != null && now - requestedAt >= FOLLOW_UP_AFTER_MS && requestedAt > (followedUp ?? 0);
  if (revalidated || followUp) revalidateSitePaths();
  if (revalidated) await marker.set("last-boundary", boundary);
  if (followUp) await marker.set("followed-up", requestedAt);
  const requested = followUp ? requestedAt : (await marker.get<number>("requested-at"))?.value;
  const followed = followUp ? requestedAt : followedUp;
  const nextAt = await computeSiteNextAtD1(db, now, timezone, { requestedAt: requested, followedUp: followed });
  await scheduleSiteRefreshWake(nextAt);
  return { revalidated, followUp, nextAt };
}

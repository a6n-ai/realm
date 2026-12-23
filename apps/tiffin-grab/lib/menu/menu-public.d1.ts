import type { Db } from "@/db/d1/client";
import { sharedCache } from "@/lib/cache";
import { dishFactLines } from "@/lib/landing/health-dishes.pure";
import { revalidatePublicSiteD1 } from "@/lib/landing/revalidate-site.d1";
import { getMealTypes } from "./meal-types-settings.d1";
import { dishPickCounts, getPublishedWeek } from "./menu.d1";

// Same cache name as the Postgres service, so both sides evict the same entries while they coexist.
const publishedCache = sharedCache("published-week");
// Pick counts move slowly (weekly picks over 12 weeks); six hours stale is fine and spares a ~34k-row aggregate that runs once per key per window.
const pickCountCache = sharedCache("dish-pick-counts", 21_600_000);

/** The published poster cache and the public site's revalidation: pass as `evictPublished` to menu writes. */
export async function evictPublishedD1(db: Db): Promise<void> {
  await publishedCache.evictAll();
  revalidatePublicSiteD1(db);
}

/** The two public reads of the menu the way the site calls them: cached poster of a released week, and the pick counts that mark popular dishes. */
export function menuPublicD1(db: Db) {
  const env = { mealTypes: () => getMealTypes(db), dishFactLines };
  return {
    getPublishedWeek: (foodCategory: string, weekStart?: string, organizationId?: string | null) =>
      publishedCache.getOrSet(`${weekStart ?? "current"}:${organizationId ?? "-"}:${foodCategory}`, () => getPublishedWeek(db, foodCategory, weekStart, organizationId, env)),
    dishPickCounts: (sinceWeekStart: string, foodCategory: string) => pickCountCache.getOrSet(`${sinceWeekStart}:${foodCategory}`, () => dishPickCounts(db, sinceWeekStart, foodCategory)),
  };
}

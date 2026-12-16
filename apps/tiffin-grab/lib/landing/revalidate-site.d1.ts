import { runInBackground } from "@foundry/cloud/background";
import type { Db } from "@/db/d1/client";
import { computeSiteNextAtD1 } from "@/lib/landing/site-boundaries.d1";
import { publicSiteState, revalidateSitePaths } from "@/lib/landing/site-state";
import { scheduleSiteRefreshWake } from "@/lib/runtime/workflow-wake";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

/** D1 twin of revalidatePublicSite: clears the public pages now, and records when, so the public-site check follows up once other isolates' copies expire. */
export function revalidatePublicSiteD1(db: Db): void {
  revalidateSitePaths();
  try {
    runInBackground(async () => {
      const now = Date.now();
      const followedUp = (await publicSiteState.get<number>("followed-up"))?.value;
      await publicSiteState.set("requested-at", now);
      const { timezone } = await getAppSettingsD1(db);
      await scheduleSiteRefreshWake(await computeSiteNextAtD1(db, now, timezone, { requestedAt: now, followedUp }));
    }, "public-site requested-at");
  } catch {
    // no request context
  }
}

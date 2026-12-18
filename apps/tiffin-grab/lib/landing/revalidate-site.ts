import { computeSiteNextAt } from "@/lib/landing/site-boundaries";
import { runInBackground } from "@foundry/cloud/background";
import { scheduleSiteRefreshWake } from "@/lib/runtime/workflow-wake";
import { getAppSettings } from "@/lib/wire/settings.d1";

import { publicSiteState, revalidateSitePaths } from "@/lib/landing/site-state";
export { publicSiteState, publicApiCache, revalidateSitePaths } from "@/lib/landing/site-state";
// Other isolates may still hold the old data in their L1 when this regenerates; the public-site check revalidates once
// more after that window, keyed on the time recorded here.
export function revalidatePublicSite(): void {
  revalidateSitePaths();
  try {
    // One wake at computeSiteNextAt, which already includes requestedAt+90s and any sooner boundary.
    runInBackground(async () => {
      const now = Date.now();
      const followedUp = (await publicSiteState.get<number>("followed-up"))?.value;
      await publicSiteState.set("requested-at", now);
      const { timezone } = await getAppSettings();
      const nextAt = await computeSiteNextAt(now, timezone, { requestedAt: now, followedUp });
      await scheduleSiteRefreshWake(nextAt);
    }, "public-site requested-at");
  } catch {
    // no request context
  }
}

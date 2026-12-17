import { getGoogleReviewsConfig, shouldNudge, writeReviewUrl } from "@foundry/google-reviews";
import type { Db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { hasHadATiffin, reviewNudgeStoreD1 } from "@/lib/notifications/review-nudge.service.d1";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config.d1";

export async function reviewNudgeUrlD1(db: Db): Promise<string | null> {
  const session = await getSession();
  const email = session?.user?.email;
  if (!email) return null;
  const cfg = await getGoogleReviewsConfig(integrationsConfigReadStore(db));
  if (!cfg.installed || !cfg.placeId) return null;
  if (!shouldNudge(await reviewNudgeStoreD1(db).get(email))) return null;
  if (!(await hasHadATiffin(db, session.user.id))) return null;
  return writeReviewUrl(cfg.placeId);
}

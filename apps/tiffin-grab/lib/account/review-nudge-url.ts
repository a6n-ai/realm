import { getGoogleReviewsConfig, shouldNudge, writeReviewUrl } from "@foundry/google-reviews";
import { getSession } from "@/lib/auth/session";
import { hasHadATiffin, reviewNudgeStore } from "@/lib/notifications/review-nudge.service";
import { integrationsConfigReadStore } from "@/lib/payments/integrations-config";
import { currentUserId } from "@/lib/services/session-service";

/** Where the "review us" banner points, or null when this customer is not to be asked. */
export async function reviewNudgeUrl(): Promise<string | null> {
  const email = (await getSession())?.user?.email;
  if (!email) return null;
  const cfg = await getGoogleReviewsConfig(integrationsConfigReadStore);
  if (!cfg.installed || !cfg.placeId) return null;
  if (!shouldNudge(await reviewNudgeStore.get(email))) return null;
  const userId = await currentUserId();
  if (userId == null || !(await hasHadATiffin(userId))) return null;
  return writeReviewUrl(cfg.placeId);
}

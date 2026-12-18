import { appTodayIso } from "@/lib/dates/today";
import { and, eq, isNull, lt } from "drizzle-orm";
import { dispatchReviewNudge, getGoogleReviewsConfig } from "@foundry/google-reviews";
import { db } from "@/db/client";
import { deliveries, orders, reviewNudges, users } from "@/db/schema";
import { appOrigin, authSecret } from "@/lib/runtime/env";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { integrationsConfigStore } from "@/lib/payments/integrations-config";
import { reviewNudgeStore } from "@/lib/notifications/review-nudge.service";
import { renderEmailTemplate } from "@relay/email";
import { reviewNudgeEmailProvider } from "./review-nudge-provider";
import { BRAND_NAME } from "@/lib/brand";

export async function runReviewNudges(): Promise<{ candidates: number }> {
  const cfg = await getGoogleReviewsConfig(integrationsConfigStore);
  if (!cfg.installed || !cfg.placeId) {
    throw new Error("plugin not configured");
  }

  // Signs the CASL-required unsubscribe link with the app's one server signing secret.
  const unsubscribeSecret = authSecret("review-nudge");
  const baseUrl = appOrigin();
  if (!unsubscribeSecret || !baseUrl) {
    throw new Error("BETTER_AUTH_SECRET/BETTER_AUTH_URL not configured");
  }

  const today = appTodayIso((await getAppSettings()).timezone);

  // The join compares users.email raw, so a mixed-case address can miss the prefilter; harmless, dispatchReviewNudge
  // re-checks with a normalized email.
  const candidates = await db
    .selectDistinct({ email: users.email, name: users.name })
    .from(deliveries)
    .innerJoin(orders, eq(deliveries.orderId, orders.id))
    .innerJoin(users, eq(orders.userId, users.id))
    .leftJoin(reviewNudges, eq(reviewNudges.email, users.email))
    .where(
      and(
        eq(deliveries.status, "scheduled"),
        lt(deliveries.deliveryDate, today),
        isNull(reviewNudges.email),
        // Opted-out users are never mailed — same rule notifications/policy.ts
        // applies to the outbox (email defers to this flag with no pref row).
        eq(users.notifyEmail, true),
      ),
    )
    // ponytail: capped batch, add a cursor if the backlog ever exceeds one run
    .limit(200);

  for (const c of candidates) {
    if (!c.email) continue;
    await dispatchReviewNudge({
      email: c.email,
      name: c.name ?? undefined,
      businessName: BRAND_NAME,
      configStore: integrationsConfigStore,
      nudgeStore: reviewNudgeStore,
      emailProvider: reviewNudgeEmailProvider(),
      renderEmail: renderEmailTemplate,
      unsubscribeSecret,
      baseUrl,
    });
  }

  return { candidates: candidates.length };
}

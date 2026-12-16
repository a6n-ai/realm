import { dispatchReviewNudge, getGoogleReviewsConfig } from "@foundry/google-reviews";
import { renderEmailTemplate } from "@relay/email";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { BRAND_NAME } from "@/lib/brand";
import { appTodayIso } from "@/lib/dates/today";
import { integrationsConfigStore } from "@/lib/payments/integrations-config.d1";
import { appOrigin, authSecret } from "@/lib/runtime/env";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { reviewNudgeEmailProviderD1 } from "./review-nudge-provider.d1";
import { reviewNudgeStoreD1 } from "./review-nudge.service.d1";

export async function runReviewNudges(db: Db, now = Date.now()): Promise<{ candidates: number }> {
  const configStore = integrationsConfigStore(db);
  const cfg = await getGoogleReviewsConfig(configStore);
  if (!cfg.installed || !cfg.placeId) throw new Error("plugin not configured");

  // Signs the CASL-required unsubscribe link with the app's one server signing secret.
  const unsubscribeSecret = authSecret("review-nudge");
  const baseUrl = appOrigin();
  if (!unsubscribeSecret || !baseUrl) throw new Error("BETTER_AUTH_SECRET/BETTER_AUTH_URL not configured");

  const today = appTodayIso((await getAppSettingsD1(db, now)).timezone, now);

  // The join compares users.email raw, so a mixed-case address can miss the prefilter; harmless, dispatchReviewNudge
  // re-checks with a normalized email.
  const candidates = await db
    .selectDistinct({ email: s.users.email, name: s.users.name })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.users, eq(s.orders.userId, s.users.id))
    .leftJoin(s.reviewNudges, eq(s.reviewNudges.email, s.users.email))
    .where(
      and(
        eq(s.deliveries.status, "scheduled"),
        lt(s.deliveries.deliveryDate, today),
        isNull(s.reviewNudges.email),
        // Opted-out users are never mailed: the same rule notifications/policy.ts applies to the outbox.
        eq(s.users.notifyEmail, true),
      ),
    )
    // ponytail: capped batch, add a cursor if the backlog ever exceeds one run
    .limit(200);

  const nudgeStore = reviewNudgeStoreD1(db);
  const emailProvider = reviewNudgeEmailProviderD1(db, { now });
  for (const c of candidates) {
    if (!c.email) continue;
    await dispatchReviewNudge({
      email: c.email,
      name: c.name ?? undefined,
      businessName: BRAND_NAME,
      configStore,
      nudgeStore,
      emailProvider,
      renderEmail: renderEmailTemplate,
      unsubscribeSecret,
      baseUrl,
    });
  }
  return { candidates: candidates.length };
}

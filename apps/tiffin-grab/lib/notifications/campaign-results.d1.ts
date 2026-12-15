import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { cloudWatchSesMetrics, type EmailMetricsProvider } from "@relay/email";
import { awsRegion } from "@/lib/runtime/env";
import { DAY_S, mergeCounts } from "./campaign-results.pure";

/** SES campaign Delivery/Open/Click totals are pulled on demand into campaign.counts. */
export async function refreshCampaignResults(
  db: Db,
  id: string,
  metrics: EmailMetricsProvider = cloudWatchSesMetrics({ region: awsRegion() }),
): Promise<{ counts: Record<string, number> } | null> {
  const [row] = await db.select({ id: s.campaign.id, sentAt: s.campaign.sentAt, counts: s.campaign.counts }).from(s.campaign).where(eq(s.campaign.id, id));
  if (!row) return null;
  const current = (row.counts ?? {}) as Record<string, number>;
  if (row.sentAt == null) return { counts: current };

  // Day buckets from the day before the send: opens keep trickling in for weeks.
  const start = new Date((Math.floor(Number(row.sentAt) / 1000 / DAY_S) - 1) * DAY_S * 1000);
  const fresh = await metrics.campaignTotals(row.id, { start, end: new Date() });
  const counts = mergeCounts(current, fresh);
  const patch = Object.fromEntries((["delivered", "opened", "clicked"] as const).filter((k) => k in counts).map((k) => [k, counts[k]]));
  // Only the CloudWatch keys: a webhook bounce/complaint landing meanwhile is kept.
  await db
    .update(s.campaign)
    .set({ counts: sql`json_patch(coalesce(${s.campaign.counts}, '{}'), ${JSON.stringify(patch)})` as never })
    .where(eq(s.campaign.id, row.id));
  return { counts };
}

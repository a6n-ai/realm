import { DAY_MS } from "@foundry/commons/util/dates";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { EmailStream } from "@relay/email";
import { db } from "@/db/client";
import { sharedCache } from "@/lib/cache";
import { notificationOutbox as o } from "@/db/schema";
import { getTrackedEmailEvents } from "@/lib/notifications/tracked-email-events";

import { rollupVolume, type Volume, type VolumeRow } from "./email-volume.pure";

export { rollupVolume, type VolumeRow };

const n = (cond: ReturnType<typeof isNotNull>) => sql<number>`count(*) filter (where ${cond})::int`;

const cache = sharedCache("email-volume", 10 * 60 * 1000);

/** Per-stream counts of email outbox rows stamped in the last 30 days, from the app DB (not SES). */
export function emailVolumeByStream(streams: EmailStream[], now = Date.now()): Promise<Record<string, Volume>> {
  return cache.getOrSet(streams.map((s) => `${s.id}:${s.kind}`).join(","), () => queryVolume(streams, now));
}

// ponytail: seq scan of 30 days of outbox, cached 10 min; add (channel, created_at) index in @relay/engine if it gets slow
async function queryVolume(streams: EmailStream[], now: number): Promise<Record<string, Volume>> {
  const rows = await db
    .select({
      event: o.event,
      campaign: sql<boolean>`${o.campaignId} is not null`,
      send: n(eq(o.status, "sent")),
      delivery: n(isNotNull(o.deliveredAt)),
      delivery_delay: n(isNotNull(o.delayedAt)),
      open: n(isNotNull(o.openedAt)),
      click: n(isNotNull(o.clickedAt)),
      bounce: n(isNotNull(o.bouncedAt)),
      complaint: n(isNotNull(o.complainedAt)),
      reject: n(isNotNull(o.rejectedAt)),
      rendering_failure: n(isNotNull(o.renderFailedAt)),
    })
    .from(o)
    .where(and(eq(o.channel, "email"), gte(o.createdAt, now - 30 * DAY_MS)))
    .groupBy(o.event, sql`${o.campaignId} is not null`);
  return rollupVolume(rows, new Set(await getTrackedEmailEvents()), streams);
}

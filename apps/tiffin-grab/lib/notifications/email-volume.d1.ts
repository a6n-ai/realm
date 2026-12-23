import { DAY_MS } from "@foundry/commons/util/dates";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { EmailStream } from "@relay/email";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { sharedCache } from "@/lib/cache";
import { getTrackedEmailEventsD1 } from "./tracked-email-events.d1";
import { rollupVolume, type Volume, type VolumeRow } from "./email-volume.pure";

export { rollupVolume, type VolumeRow };

const o = s.notificationOutbox;
const n = (cond: ReturnType<typeof isNotNull>) => sql<number>`count(*) filter (where ${cond})`;

const cache = sharedCache("email-volume", 10 * 60 * 1000);

/** Per-stream counts of email outbox rows stamped in the last 30 days, from the app DB (not SES). */
export function emailVolumeByStream(db: Db, streams: EmailStream[], now = Date.now()): Promise<Record<string, Volume>> {
  return cache.getOrSet(streams.map((st) => `${st.id}:${st.kind}`).join(","), () => queryVolume(db, streams, now));
}

async function queryVolume(db: Db, streams: EmailStream[], now: number): Promise<Record<string, Volume>> {
  const rows = await db
    .select({
      event: o.event,
      campaign: sql<number>`${o.campaignId} is not null`,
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
  return rollupVolume(rows.map((r) => ({ ...r, campaign: Boolean(r.campaign) })), new Set(await getTrackedEmailEventsD1(db)), streams);
}

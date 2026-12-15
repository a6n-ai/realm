import type { Channel } from "@relay/engine";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { resolveAudience, type AudienceDeps } from "./audience.d1";
import { contactVars } from "./campaign.pure";
import { enqueueMany } from "./enqueue.d1";

export { contactVars };

const BATCH = 500;

export interface MaterializeDeps {
  resolveSegment: AudienceDeps["resolveSegment"];
  now?: number;
  mailingCountry?: string;
}

/**
 * Expand a campaign into outbox rows.
 *
 * Idempotent by construction: the dedupe key is per (campaign, recipient) and
 * the outbox has a unique index on it, so a crash halfway through a 10k send is
 * fixed by running this again rather than by reconciliation. The status flip to
 * 'sending' happens first so the scheduler cannot pick the same campaign up
 * twice concurrently.
 */
export async function materializeCampaign(
  db: Db,
  deps: MaterializeDeps,
  campaignPublicId: string,
): Promise<{ queued: number }> {
  const now = deps.now ?? Date.now();
  const claimed = await db
    .update(s.campaign)
    .set({ status: "sending", updatedAt: now })
    .where(
      and(
        eq(s.campaign.id, campaignPublicId),
        inArray(s.campaign.status, ["draft", "scheduled", "sending"]),
      ),
    )
    .returning({
      id: s.campaign.id,
      audience: s.campaign.audience,
      channels: s.campaign.channels,
    });

  const campaign = claimed[0];
  if (!campaign) return { queued: 0 };

  const recipients = await resolveAudience(
    db,
    { resolveSegment: deps.resolveSegment, now: deps.now, mailingCountry: deps.mailingCountry },
    campaign.audience,
  );

  let queued = 0;
  for (let i = 0; i < recipients.length; i += BATCH) {
    const slice = recipients.slice(i, i + BATCH);
    await enqueueMany(
      db,
      slice.map((r) => ({
        recipientId: r.userId,
        recipientEmail: r.email,
        recipientPhone: r.phone,
        title: "",
        body: "",
        kind: "marketing" as const,
        campaignId: campaign.id,
        channels: campaign.channels as Channel[],
        data: { contact: contactVars(r) },
        dedupeKey: `cmp:${campaignPublicId}:${(r.email ?? r.phone ?? "").toLowerCase()}`,
      })),
    );
    queued += slice.length;
  }

  const finishedAt = deps.now ?? Date.now();
  await db
    .update(s.campaign)
    .set({
      status: "sent",
      sentAt: finishedAt,
      updatedAt: finishedAt,
      counts: sql<Record<string, number>>`json_set(coalesce(${s.campaign.counts}, '{}'), '$.queued', ${queued})`,
    })
    .where(eq(s.campaign.id, campaign.id));

  return { queued };
}

export async function dueCampaigns(db: Db, now: number = Date.now()): Promise<string[]> {
  const rows = await db
    .select({ publicId: s.campaign.id })
    .from(s.campaign)
    .where(and(eq(s.campaign.status, "scheduled"), lte(s.campaign.scheduledAt, now)));
  return rows.map((r) => r.publicId);
}

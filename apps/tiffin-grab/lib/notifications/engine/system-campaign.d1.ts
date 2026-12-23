import { makePublicId } from "@foundry/database";
import type { AudienceDef, Channel } from "@relay/engine";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit, type Stmt } from "@/lib/menu/batch.d1";
import { enqueueMany } from "./enqueue.d1";

const BATCH = 500;
const newCampaignId = makePublicId("cam");
const newContentId = makePublicId("cmc");

export interface SystemCampaignSeed {
  key: string;
  name: string;
  channels: Channel[];
  content: { channel: Channel; locale: string; subject: string; html?: string; text?: string; body?: string }[];
}

/**
 * Find the system campaign for `key`, creating it with `seed` content the first
 * time. Content is only ever seeded: once it exists, staff own the copy.
 */
export async function ensureSystemCampaign(
  db: Db,
  seed: SystemCampaignSeed,
): Promise<{ id: string; publicId: string }> {
  const [existing] = await db
    .select({ id: s.campaign.id, publicId: s.campaign.id })
    .from(s.campaign)
    .where(eq(s.campaign.systemKey, seed.key))
    .limit(1);
  if (existing) return existing;

  const id = newCampaignId();
  const now = Date.now();
  const stmts: Stmt[] = [
    db
      .insert(s.campaign)
      .values({
        id,
        name: seed.name,
        channels: seed.channels,
        audience: {} as AudienceDef,
        status: "sent",
        systemKey: seed.key,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: s.campaign.systemKey }),
    ...seed.content.map((c) => ({
      // Only seed content if our campaign row won the INSERT; a concurrent loser writes nothing.
      sql: `INSERT INTO campaign_content (id, created_at, updated_at, campaign_id, channel, locale, subject, body, html, text, revision, attachments)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]'
            WHERE EXISTS (SELECT 1 FROM campaign WHERE id = ?)
            ON CONFLICT (campaign_id, channel, locale) DO NOTHING`,
      params: [
        newContentId(),
        now,
        now,
        id,
        c.channel,
        c.locale,
        c.subject,
        c.body ?? null,
        c.html ?? null,
        c.text ?? null,
        id,
      ],
    })),
  ];

  await commit(db, stmts, () => new Error("unreachable"));
  const [row] = await db
    .select({ id: s.campaign.id, publicId: s.campaign.id })
    .from(s.campaign)
    .where(eq(s.campaign.systemKey, seed.key))
    .limit(1);
  return row!;
}

/**
 * Send a system campaign to `recipients`. Re-runnable: `runKey` scopes the
 * dedupe key, so the same run (e.g. one menu week) reaches a recipient at most
 * once, while the next run reaches them again. Rows are marketing-kind, so an
 * unsubscribed or bounced address is dropped at enqueue like any campaign.
 */
export async function runSystemCampaign(
  db: Db,
  key: string,
  input: { runKey: string; recipients: { userId: string; name?: string | null }[]; vars?: Record<string, unknown>; href?: string },
): Promise<{ queued: number } | { error: string; status: number }> {
  const [campaign] = await db
    .select({ id: s.campaign.id, publicId: s.campaign.id, channels: s.campaign.channels })
    .from(s.campaign)
    .where(eq(s.campaign.systemKey, key))
    .limit(1);
  if (!campaign) return { error: "System campaign not set up", status: 404 };

  const [beforeRow] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.notificationOutbox)
    .where(eq(s.notificationOutbox.campaignId, campaign.id));
  const before = Number(beforeRow?.count ?? 0);

  for (let i = 0; i < input.recipients.length; i += BATCH) {
    const slice = input.recipients.slice(i, i + BATCH);
    await enqueueMany(
      db,
      slice.map((r) => ({
        recipientId: r.userId,
        title: "",
        body: "",
        href: input.href,
        kind: "marketing" as const,
        campaignId: campaign.id,
        channels: campaign.channels as Channel[],
        data: { contact: { name: r.name ?? "" }, ...(input.vars ?? {}) },
        dedupeKey: `cmp:${campaign.publicId}:${input.runKey}:${r.userId}`,
      })),
    );
  }

  // Counted from the outbox, not the loop: suppressed and already-sent recipients write no row.
  const [afterRow] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.notificationOutbox)
    .where(eq(s.notificationOutbox.campaignId, campaign.id));
  const queued = Number(afterRow?.count ?? 0) - before;

  const now = Date.now();
  await db
    .update(s.campaign)
    .set({
      sentAt: now,
      updatedAt: now,
      counts: sql<Record<string, number>>`json_set(coalesce(${s.campaign.counts}, '{}'), '$.queued', coalesce(cast(json_extract(${s.campaign.counts}, '$.queued') as integer), 0) + ${queued})`,
    })
    .where(eq(s.campaign.id, campaign.id));

  return { queued };
}

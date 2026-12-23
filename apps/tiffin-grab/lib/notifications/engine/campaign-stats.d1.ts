import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit, type Stmt } from "@/lib/menu/batch.d1";

const STAMP_COLUMNS = {
  delivered: "deliveredAt",
  opened: "openedAt",
  clicked: "clickedAt",
  bounced: "bouncedAt",
  complained: "complainedAt",
  delayed: "delayedAt",
  rejected: "rejectedAt",
  render_failed: "renderFailedAt",
} as const;

type StampColumn = (typeof STAMP_COLUMNS)[keyof typeof STAMP_COLUMNS];

/**
 * Attribute an SES event to its campaign via the provider message id stamped on
 * the outbox row when it was sent. Every status is also stamped on the row
 * itself; a transactional send has no campaign_id, so that is all it records.
 */
export async function recordCampaignEvent(
  db: Db,
  providerMessageId: string,
  type: string,
  now: number = Date.now(),
): Promise<void> {
  const o = s.notificationOutbox;
  const [row] = await db
    .select({ id: o.id, campaignId: o.campaignId })
    .from(o)
    .where(eq(o.providerMessageId, providerMessageId))
    .limit(1);
  if (!row) return;

  const stmts: Stmt[] = [];
  // Per-message state, for every send (transactional too): first event wins.
  const column: StampColumn | undefined = Object.hasOwn(STAMP_COLUMNS, type)
    ? STAMP_COLUMNS[type as keyof typeof STAMP_COLUMNS]
    : undefined;
  if (column) {
    stmts.push(
      db
        .update(o)
        .set({ [column]: sql`coalesce(${o[column]}, ${now})`, updatedAt: now } as never)
        .where(eq(o.id, row.id)),
    );
  }
  if (row.campaignId) {
    const path = /^[A-Za-z0-9_]+$/.test(type) ? `$.${type}` : `$."${type.replace(/"/g, '\\"')}"`;
    stmts.push(
      db
        .update(s.campaign)
        .set({
          counts: sql<Record<string, number>>`json_set(coalesce(${s.campaign.counts}, '{}'), ${path}, coalesce(cast(json_extract(${s.campaign.counts}, ${path}) as integer), 0) + 1)`,
          updatedAt: now,
        })
        .where(eq(s.campaign.id, row.campaignId)),
    );
  }
  if (stmts.length > 0) {
    await commit(db, stmts, () => new Error("unreachable"));
  }
}

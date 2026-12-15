import { CLAIM_LEASE_MS, createRateLimiter, MAX_ATTEMPTS, nextBackoffMs, type Channel } from "@relay/engine";
import { and, asc, eq, inArray, lte, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { claimLease, splitExhausted } from "./drain.pure";
import type { ChannelHandler, OutboxRow } from "./handlers.d1";

export { CLAIM_LEASE_MS, claimLease, createRateLimiter, splitExhausted };

type RateLimiter = ReturnType<typeof createRateLimiter>;

export type DrainTerminal = {
  status: "sent" | "failed";
  skipped?: boolean;
  providerMessageId?: string | null;
  lastError?: string | null;
};

export interface DrainDeps {
  handlers: Record<Channel, ChannelHandler | undefined>;
  rateLimiter?: RateLimiter;
  /**
   * Sends per row before it is marked failed. Defaults to MAX_ATTEMPTS; 1 means
   * send once and leave recovery to a person (Retry failed, or a resend).
   */
  maxAttempts?: number;
  /** Host hook after a row reaches a terminal or retry-pending state. */
  onProcessed?: (row: OutboxRow, outcome: DrainTerminal) => Promise<void>;
  /** Host check run just before a row sends. A returned reason fails the row for good, with no retry. */
  beforeSend?: (row: OutboxRow) => Promise<string | null>;
}

/** Due rows a drain may claim: pending ones, and processing ones whose lease ran out. */
export function claimableWhere(cols: { status: AnyColumn; nextAttemptAt: AnyColumn }, now: number) {
  return and(inArray(cols.status, ["pending", "processing"]), lte(cols.nextAttemptAt, now));
}

/** Match a row only while this claim's lease still holds it, so a stale tick cannot overwrite a newer outcome. */
export function leaseHeld(cols: { id: AnyColumn; status: AnyColumn; nextAttemptAt: AnyColumn }, id: string, lease: number) {
  return and(eq(cols.id, id), eq(cols.status, "processing"), eq(cols.nextAttemptAt, lease));
}

const INTERRUPTED_ERROR = "Stopped after repeated interrupted sends";

/**
 * Atomically claim up to `limit` due rows in a single UPDATE ... RETURNING:
 * expired processing rows already at `maxAttempts` fail in place, and the
 * rest flip to `processing` with a new lease and incremented `attempts`.
 *
 * Transactional rows are claimed first: a large campaign must never delay an
 * order receipt queued a moment later.
 */
async function claim(
  db: Db,
  limit: number,
  now: number,
  maxAttempts: number,
): Promise<{ deliver: OutboxRow[]; exhausted: OutboxRow[]; lease: number }> {
  const o = s.notificationOutbox;
  const leased = claimLease(now);
  const due = db
    .select({ id: o.id })
    .from(o)
    .where(claimableWhere(o, now))
    .orderBy(sql`${o.kind} = 'transactional' desc`, asc(o.nextAttemptAt))
    .limit(limit);

  const rows = await db
    .update(o)
    .set({
      status: sql<OutboxRow["status"]>`case when ${o.status} = 'processing' and ${o.attempts} >= ${maxAttempts} then 'failed' else 'processing' end`,
      lastError: sql<string | null>`case when ${o.status} = 'processing' and ${o.attempts} >= ${maxAttempts} then ${INTERRUPTED_ERROR} else ${o.lastError} end`,
      nextAttemptAt: sql<number>`case when ${o.status} = 'processing' and ${o.attempts} >= ${maxAttempts} then ${o.nextAttemptAt} else ${leased.nextAttemptAt} end`,
      attempts: sql<number>`case when ${o.status} = 'processing' and ${o.attempts} >= ${maxAttempts} then ${o.attempts} else ${o.attempts} + 1 end`,
      updatedAt: now,
    })
    .where(inArray(o.id, due))
    .returning();

  const exhausted = rows.filter((r) => r.status === "failed");
  // SQLite UPDATE ... RETURNING does not preserve the subquery's ORDER BY; re-apply transactional-first.
  const deliver = rows
    .filter((r) => r.status === "processing")
    .sort((a, b) => (a.kind === "transactional" ? 0 : 1) - (b.kind === "transactional" ? 0 : 1));
  return { deliver, exhausted, lease: leased.nextAttemptAt };
}

async function process(
  db: Db,
  row: OutboxRow,
  handler: ChannelHandler | undefined,
  maxAttempts: number,
  lease: number,
  onProcessed?: DrainDeps["onProcessed"],
  beforeSend?: DrainDeps["beforeSend"],
): Promise<void> {
  const o = s.notificationOutbox;
  const held = leaseHeld(o, row.id, lease);
  // `claim` already incremented `attempts` in the UPDATE ... RETURNING row.
  const attempts = row.attempts;
  try {
    const refusal = await beforeSend?.(row);
    if (refusal) {
      const failed = await db
        .update(o)
        .set({ status: "failed", attempts, lastError: refusal })
        .where(held)
        .returning({ id: o.id });
      if (failed.length > 0) await onProcessed?.(row, { status: "failed", lastError: refusal });
      return;
    }
    if (!handler) throw new Error(`No handler for channel ${row.channel}`);
    const result = await handler(row);
    // null = skipped (no DB template for this event/channel). Terminal, no retry.
    const written = await db
      .update(o)
      .set(
        result
          ? { status: "sent", attempts, providerMessageId: result.providerMessageId, lastError: null }
          : { status: "sent", attempts, providerMessageId: null, lastError: "skipped: no template" },
      )
      .where(held)
      .returning({ id: o.id });
    // Another tick reclaimed the row after our lease ran out; its outcome stands.
    if (written.length === 0) return;
    await onProcessed?.(row, {
      status: "sent",
      skipped: !result,
      providerMessageId: result?.providerMessageId ?? null,
    });
  } catch (err) {
    const lastError = err instanceof Error ? err.message : String(err);
    const dead = attempts >= maxAttempts;
    const failed = await db
      .update(o)
      .set({
        status: dead ? "failed" : "pending",
        attempts,
        lastError,
        nextAttemptAt: Date.now() + nextBackoffMs(attempts),
      })
      .where(held)
      .returning({ id: o.id });
    if (dead && failed.length > 0) await onProcessed?.(row, { status: "failed", lastError });
  }
}

export async function drainOnce(db: Db, deps: DrainDeps, limit = 25): Promise<number> {
  const maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS;
  const { deliver, exhausted, lease } = await claim(db, limit, Date.now(), maxAttempts);
  for (const row of exhausted) await deps.onProcessed?.(row, { status: "failed", lastError: INTERRUPTED_ERROR });
  for (const row of deliver) {
    // Serialized on purpose: the rate limiter exists to hold a send ceiling,
    // which Promise.all over the batch would blow straight through.
    if (deps.rateLimiter && row.channel !== "in_app") await deps.rateLimiter.take();
    await process(
      db,
      row,
      deps.handlers[row.channel as Channel],
      maxAttempts,
      lease,
      deps.onProcessed,
      deps.beforeSend,
    );
  }
  return deliver.length + exhausted.length;
}

export async function drainPending(db: Db, deps: DrainDeps, limit = 25, maxBatches = 20): Promise<number> {
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const n = await drainOnce(db, deps, limit);
    total += n;
    if (n < limit) break;
  }
  return total;
}

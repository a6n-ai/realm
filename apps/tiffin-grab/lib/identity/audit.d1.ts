import { createLogger } from "@foundry/commons/logger";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { jsonSafe, type AuditEntryOf } from "./audit.pure";

const log = createLogger("audit");

export type AuditEntryD1 = AuditEntryOf<string | null>;

// Same actor, entity, operation and changes recorded inside the window. Served by audit_log_entity_idx.
async function recentlyRecorded(db: Db, entry: AuditEntryD1, changes: Record<string, unknown> | null, windowMs: number, now: number) {
  const a = s.auditLog;
  const [hit] = await db
    .select({ one: sql`1` })
    .from(a)
    .where(and(
      eq(a.entity, entry.entity),
      eq(a.entityPublicId, entry.entityPublicId),
      gt(a.createdAt, now - windowMs),
      eq(a.operation, entry.operation),
      entry.createdBy == null ? isNull(a.createdBy) : eq(a.createdBy, entry.createdBy),
      changes == null ? isNull(a.changes) : sql`${a.changes} = json(${JSON.stringify(changes)})`,
    ))
    .limit(1);
  return Boolean(hit);
}

/**
 * Best-effort insert: an audit failure never breaks the caller. `skipRepeatWithinMs` drops a row identical to one already
 * written in that window; only for idempotent access events, never for logins, failed logins or writes.
 */
export async function recordAuditD1(db: Db, entry: AuditEntryD1, opts: { skipRepeatWithinMs?: number; now?: number } = {}): Promise<void> {
  try {
    const now = opts.now ?? Date.now();
    const changes = jsonSafe(entry.changes);
    if (opts.skipRepeatWithinMs && (await recentlyRecorded(db, entry, changes, opts.skipRepeatWithinMs, now))) return;
    await db.insert(s.auditLog).values({
      entity: entry.entity,
      entityPublicId: entry.entityPublicId,
      operation: entry.operation,
      changes,
      createdBy: entry.createdBy,
      createdAt: now,
    } as never);
  } catch (err) {
    log.error({ err }, "audit log write failed");
  }
}

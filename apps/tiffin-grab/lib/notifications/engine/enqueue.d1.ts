import { planOutboxRows, type Channel, type EnqueueInput as UpstreamEnqueueInput, type Kind, type PrefRow } from "@relay/engine";
import { inArray, sql, type AnyColumn } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit } from "@/lib/menu/batch.d1";
import { suppressionRowsFor } from "./suppression.d1";

export { planOutboxRows };

export interface EnqueueInput {
  event?: string;
  /** Either a user id, or a literal address for a recipient with no account. */
  recipientId?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  /** Shown in the in-app feed and used by the email template. */
  title: string;
  body: string;
  href?: string;
  data?: Record<string, unknown>;
  channels?: Channel[];
  kind?: Kind;
  campaignId?: string;
  /** Idempotency base; suffixed per channel so the same event enqueues once. */
  dedupeKey?: string;
  /**
   * Email only: files fetched by url at send time (like campaign attachments),
   * so the outbox row stores a link, not the bytes. The url must stay fetchable
   * without a session until the row sends or exhausts its retries.
   */
  attachments?: { filename: string; url: string; contentType: string }[];
}

interface LookedUpUser {
  email?: string | null;
  phone?: string | null;
  notifyEmail?: boolean | null;
}

const inIds = (col: AnyColumn, ids: string[]) =>
  ids.length <= 90 ? inArray(col, ids) : sql`${col} in (select value from json_each(${JSON.stringify(ids)}))`;

/**
 * Write one outbox row per resolved (recipient, channel).
 *
 * Channel resolution = requested channels ∩ user prefs for this kind, minus any
 * channel suppressed for the recipient's addresses. Missing pref row =
 * channel allowed (default-on).
 */
export async function enqueue(db: Db, input: EnqueueInput): Promise<void> {
  await enqueueMany(db, [input]);
}

const MANY_CHUNK = 500;

/**
 * `enqueue` for many recipients with the same rules, in 3 lookup queries +
 * chunked batch inserts per 500 inputs instead of per-recipient round trips.
 * Returns rows planned.
 */
export async function enqueueMany(db: Db, inputs: EnqueueInput[]): Promise<number> {
  let written = 0;
  for (let i = 0; i < inputs.length; i += MANY_CHUNK) {
    written += await enqueueChunk(db, inputs.slice(i, i + MANY_CHUNK));
  }
  return written;
}

async function enqueueChunk(db: Db, inputs: EnqueueInput[]): Promise<number> {
  if (inputs.length === 0) return 0;
  const ids = [...new Set(inputs.flatMap((i) => (i.recipientId === undefined ? [] : [i.recipientId])))];

  const prefsByUser = new Map<string, PrefRow[]>();
  const userById = new Map<string, LookedUpUser>();
  if (ids.length) {
    const [prefRows, userRows] = await Promise.all([
      db
        .select({
          userId: s.notificationPrefs.userId,
          channel: s.notificationPrefs.channel,
          kind: s.notificationPrefs.kind,
          enabled: s.notificationPrefs.enabled,
        })
        .from(s.notificationPrefs)
        .where(inIds(s.notificationPrefs.userId, ids)),
      db
        .select({
          id: s.users.id,
          email: s.users.email,
          notifyEmail: s.users.notifyEmail,
          phone: s.users.phone,
        })
        .from(s.users)
        .where(inIds(s.users.id, ids)),
    ]);
    for (const p of prefRows) {
      const list = prefsByUser.get(p.userId) ?? [];
      list.push({ channel: p.channel as Channel, kind: p.kind as Kind, enabled: p.enabled });
      prefsByUser.set(p.userId, list);
    }
    for (const u of userRows) {
      userById.set(u.id, { email: u.email, phone: u.phone, notifyEmail: u.notifyEmail });
    }
  }

  const addresses = inputs.flatMap((i) => {
    const u = i.recipientId === undefined ? undefined : userById.get(i.recipientId);
    return [i.recipientEmail ?? u?.email, i.recipientPhone ?? u?.phone].filter((a): a is string => !!a);
  });
  const suppressions = await suppressionRowsFor(db, addresses);

  const rows = planOutboxRows(inputs as unknown as UpstreamEnqueueInput[], { prefsByUser, userById, suppressions });
  if (rows.length === 0) return 0;

  const values = rows.map((r) => ({
    recipientId: (r.recipientId as string | null) ?? null,
    recipientEmail: r.recipientEmail,
    recipientPhone: r.recipientPhone,
    channel: r.channel,
    kind: r.kind,
    event: r.event as typeof s.notificationOutbox.$inferInsert.event,
    campaignId: (r.campaignId as string | null) ?? null,
    payload: r.payload,
    dedupeKey: r.dedupeKey,
  }));
  // D1 binds at most 100 params per statement; pack each batch statement under 90.
  const perRow = db.insert(s.notificationOutbox).values(values[0]!).toSQL().params.length;
  const batchRows = Math.max(1, Math.floor(90 / perRow));
  await commit(
    db,
    chunks(values, batchRows).map((slice) =>
      db.insert(s.notificationOutbox).values(slice).onConflictDoNothing({ target: s.notificationOutbox.dedupeKey }),
    ),
    () => new Error("unreachable"),
  );
  return rows.length;
}

import { makePublicId } from "@foundry/database";
import { planOutboxRows, type EnqueueInput, type PrefRow } from "@relay/engine";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appEvent } from "@/db/d1/schema/wallet";
import { commit, type Stmt } from "@/lib/menu/batch.d1";
import { EVENTS, eventCategory } from "@/lib/notifications/events";
import { renderInAppForEvent } from "@/lib/notifications/engine/template.d1";
import { broadcast, type BroadcastInput } from "@/lib/notifications/broadcast.d1";

// Email goes to relay_outbox (Relay sends it and owns its suppressions). The in-app feed and the per-user
// channel preferences stay in this app's own notifications and notification_prefs tables.

export type RelayEnqueueInput = Omit<EnqueueInput, "recipientId"> & {
  recipientId?: string;
};

export type EnqueueRelayOpts = {
  now?: number;
  /** Optional override for tracked email events; omitted reads app.tracked_email_events once. */
  trackedEvents?: readonly string[];
  /** Collects the live-bell pings for feed rows the statements insert; the caller sends them after its batch commits. */
  feed?: BroadcastInput[];
};

const newOutboxId = makePublicId("rob");
const newFeedId = makePublicId("ntf");

async function loadTrackedEvents(db: Db): Promise<Set<string>> {
  const [row] = await db.select({ v: s.app.trackedEmailEvents }).from(s.app).limit(1);
  return new Set(row?.v ?? []);
}

export async function enqueueStatementsD1(
  db: Db,
  inputs: RelayEnqueueInput[],
  opts: EnqueueRelayOpts = {},
): Promise<Stmt[]> {
  if (!inputs.length) return [];
  const ids = [...new Set(inputs.flatMap((i) => (i.recipientId === undefined ? [] : [i.recipientId])))];
  const userRows = ids.length
    ? await db
        .select({
          id: s.users.id,
          email: s.users.email,
          phone: s.users.phone,
          notifyEmail: s.users.notifyEmail,
          locale: s.users.locale,
        })
        .from(s.users)
        .where(sql`${s.users.id} in (select value from json_each(${JSON.stringify(ids)}))`)
    : [];

  const userById = new Map(userRows.map((u) => [u.id, u]));
  const prefRows = ids.length
    ? await db
        .select({ userId: s.notificationPrefs.userId, channel: s.notificationPrefs.channel, kind: s.notificationPrefs.kind, enabled: s.notificationPrefs.enabled })
        .from(s.notificationPrefs)
        .where(sql`${s.notificationPrefs.userId} in (select value from json_each(${JSON.stringify(ids)}))`)
    : [];
  const prefsByUser = new Map<string, PrefRow[]>();
  for (const p of prefRows) {
    prefsByUser.set(p.userId, [...(prefsByUser.get(p.userId) ?? []), { channel: p.channel, kind: p.kind, enabled: p.enabled }]);
  }
  const planned = planOutboxRows(inputs as unknown as EnqueueInput[], {
    prefsByUser,
    userById: userById as never,
    suppressions: [],
  });

  const needsTracked = planned.some((p) => p.channel === "email" && p.kind !== "marketing" && p.event && eventCategory(p.event) !== "account");
  const tracked = opts.trackedEvents
    ? new Set(opts.trackedEvents)
    : needsTracked
      ? await loadTrackedEvents(db)
      : new Set<string>();

  const now = opts.now ?? Date.now();
  const stmts: Stmt[] = [];
  for (const p of planned) {
    if (p.channel === "in_app" && p.recipientId != null) {
      const uid = String(p.recipientId);
      const vars = (p.payload.vars ?? {}) as Record<string, unknown>;
      // Same rule as the engine drain: an event with no in-app copy gets no feed row.
      const rendered = p.event
        ? await renderInAppForEvent(db, p.event, userById.get(uid)?.locale ?? "en", vars)
        : { title: p.payload.title as string, body: p.payload.body as string };
      if (!rendered) continue;
      const id = newFeedId();
      const href = (p.payload.href as string | null | undefined) ?? null;
      stmts.push(
        db.insert(s.notifications).values({ id, userId: uid, event: (p.event ?? null) as never, title: rendered.title, body: rendered.body, href, createdAt: now, updatedAt: now } as never),
      );
      opts.feed?.push({ userId: uid, publicId: id, event: p.event ?? null, title: rendered.title, body: rendered.body, href });
      continue;
    }
    if (p.channel !== "email" || !p.recipientEmail) continue;
    const recipientId = p.recipientId == null ? null : String(p.recipientId);
    const locale = recipientId == null ? "en" : (userById.get(recipientId)?.locale ?? "en");
    const event = p.event;
    const stream =
      p.kind === "marketing"
        ? "marketing"
        : event && eventCategory(event) !== "account" && tracked.has(event)
          ? "tracked"
          : "transactional";
    const id = newOutboxId();
    const validEvent = event && event in EVENTS && (appEvent.enumValues as readonly string[]).includes(event) ? event : null;
    stmts.push(
      db
        .insert(s.relayOutbox)
        .values({
          id,
          idempotencyKey: p.dedupeKey ?? id,
          event: validEvent as never,
          recipientId,
          recipientEmail: p.recipientEmail,
          stream,
          payload: { ...p.payload, event, locale },
          status: "pending",
          nextAttemptAt: now,
          createdAt: now,
          updatedAt: now,
        } as never)
        .onConflictDoNothing(),
    );
  }
  return stmts;
}

export async function enqueueViaRelay(
  db: Db,
  inputs: RelayEnqueueInput[],
  opts: EnqueueRelayOpts = {},
): Promise<number> {
  const feed: BroadcastInput[] = [];
  const stmts = await enqueueStatementsD1(db, inputs, { ...opts, feed });
  if (!stmts.length) return 0;
  await commit(db, stmts, () => new Error("relay_outbox enqueue failed"));
  await Promise.all(feed.map((f) => broadcast(f)));
  return stmts.length;
}

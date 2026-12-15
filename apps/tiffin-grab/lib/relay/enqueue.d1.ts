import { makePublicId } from "@foundry/database";
import { planOutboxRows, type EnqueueInput } from "@relay/engine";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appEvent } from "@/db/d1/schema/wallet";
import { commit, type Stmt } from "@/lib/menu/batch.d1";
import { EVENTS, eventCategory } from "@/lib/notifications/events";

// Outbound only: builds and commits local relay_outbox email rows. D1 has no local
// notification_prefs, notification_outbox, or in-app feed table (Relay owns prefs, suppressions,
// and in-app delivery). Never calls Relay RPC or PG.

export type RelayEnqueueInput = Omit<EnqueueInput, "recipientId"> & {
  recipientId?: string;
};

export type EnqueueRelayOpts = {
  now?: number;
  /** Optional override for tracked email events; omitted reads app.tracked_email_events once. */
  trackedEvents?: readonly string[];
};

const newOutboxId = makePublicId("rob");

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
  const planned = planOutboxRows(inputs as unknown as EnqueueInput[], {
    prefsByUser: new Map(),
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
  const stmts = await enqueueStatementsD1(db, inputs, opts);
  if (!stmts.length) return 0;
  await commit(db, stmts, () => new Error("relay_outbox enqueue failed"));
  return stmts.length;
}

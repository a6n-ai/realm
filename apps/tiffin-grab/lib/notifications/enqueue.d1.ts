import { and, eq, exists, inArray, or } from "drizzle-orm";
import { makePublicId } from "@foundry/database";
import { planOutboxRows, type EnqueueInput as RelayEngineInput } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appEvent } from "@/db/d1/schema/wallet";
import { STAFF_ROLES } from "@/lib/roles";
import { emailViaRelay } from "@/lib/runtime/env";
import { enqueueViaRelay } from "@/lib/relay/enqueue.d1";
import { enqueueMany, type EnqueueInput } from "./engine/enqueue.d1";
import { signalOutbox } from "./outbox-signal";
import { EVENTS, type AppEvent } from "./events";

export type NoticeInput = { event: string; /** Either an account, or a literal address for someone with none (sign-in codes, invitations). */ recipientId?: string; recipientEmail?: string; title: string; body: string; /** Marketing mail rides the marketing stream and skips opt-outs. Default transactional. */ kind?: "marketing" | "transactional"; href?: string; data?: Record<string, unknown>; dedupeKey?: string; /** Email only: files fetched by url when Relay sends. */ attachments?: { filename: string; url: string; contentType: string }[] };
type Stmt = { toSQL(): { sql: string; params: unknown[] } };

export type StreamFor = (event: string) => "transactional" | "tracked" | Promise<"transactional" | "tracked">;

const newOutboxId = makePublicId("rob");

/**
 * The statements that queue one customer notice, to ride inside the caller's atomic batch: an order never lands without its notice or the
 * reverse. Email goes to `relay_outbox` (Relay sends it); channel rules are the engine's `planOutboxRows`, with no local preferences or
 * suppressions, since Relay owns those. The in-app feed is not written: D1 has no feed table, and Relay shows it. `streamFor` picks the
 * mail stream (default transactional); an event outside the app-event list is stored with a null event and keeps its name in the payload.
 */
export async function noticeStatementsD1(
  db: Db,
  n: NoticeInput,
  o: { now?: number; streamFor?: StreamFor; /** The recipient, when the caller already read it (a bulk send), so no per-notice read. */ user?: { id: string; email: string | null; phone: string | null; notifyEmail: boolean | null; locale: string | null } } = {},
): Promise<Stmt[]> {
  const [user] = n.recipientId
    ? o.user ? [o.user] : await db.select({ id: s.users.id, email: s.users.email, phone: s.users.phone, notifyEmail: s.users.notifyEmail, locale: s.users.locale }).from(s.users).where(eq(s.users.id, n.recipientId)).limit(1)
    : [];
  if (n.recipientId ? !user : !n.recipientEmail) return [];
  const now = o.now ?? Date.now();
  const planned = planOutboxRows([{ event: n.event, ...(n.recipientId ? { recipientId: n.recipientId } : {}), ...(n.recipientEmail ? { recipientEmail: n.recipientEmail } : {}), title: n.title, body: n.body, kind: n.kind, href: n.href, data: n.data, dedupeKey: n.dedupeKey, attachments: n.attachments, channels: ["email"] } as unknown as RelayEngineInput], {
    prefsByUser: new Map(),
    userById: new Map(user ? [[String(user.id), user as never]] : []),
    suppressions: [],
  });
  const stmts: Stmt[] = [];
  for (const p of planned) {
    if (p.channel !== "email" || !p.recipientEmail) continue;
    const id = newOutboxId();
    stmts.push(
      db.insert(s.relayOutbox).values({
        id,
        // The engine adds the channel suffix; a row with no key is keyed by its own id.
        idempotencyKey: p.dedupeKey ?? id,
        event: ((appEvent.enumValues as readonly string[]).includes(n.event) ? n.event : null) as never,
        recipientId: n.recipientId ?? null,
        recipientEmail: p.recipientEmail,
        stream: p.kind === "marketing" ? "marketing" : await (o.streamFor?.(n.event) ?? "transactional"),
        payload: { ...p.payload, event: n.event, locale: user?.locale ?? "en" },
        status: "pending",
        nextAttemptAt: now,
        updatedAt: now,
      } as never).onConflictDoNothing(),
    );
  }
  return stmts;
}

export type { EnqueueInput };

const withDefaults = <T extends EnqueueInput & { event?: AppEvent }>(i: T): T => ({
  ...i,
  channels: i.channels ?? (i.event ? EVENTS[i.event].channels : undefined),
});

/** Applies the per-event channel defaults from EVENTS; the consumer is signalled once the rows are written. */
export async function enqueueNotification(db: Db, input: EnqueueInput & { event: AppEvent }): Promise<void> {
  await enqueueNotifications(db, [input]);
}

/** `enqueueNotification` for a fan-out: one lookup of users and preferences for the whole list. */
export async function enqueueNotifications(db: Db, inputs: (EnqueueInput & { event: AppEvent })[]): Promise<void> {
  const rows = inputs.map(withDefaults);
  if (emailViaRelay()) await enqueueViaRelay(db, rows as never);
  else await enqueueMany(db, rows);
  await signalOutbox();
}

type StaffInput = Omit<EnqueueInput, "recipientId" | "recipientEmail" | "recipientPhone" | "event"> & {
  event?: AppEvent;
  /** The record's client: only its members (and platform super-admins) are told. null = all staff. */
  organizationId: string | null;
};

/**
 * Staff-facing fan-out: one row per active admin/member who may see the record, so a client never reads
 * another client's tickets or leads.
 */
export async function enqueueStaffNotification(db: Db, input: StaffInput): Promise<void> {
  const { organizationId, ...rest } = input;
  const canSee = organizationId == null
    ? undefined
    : or(
        eq(s.users.platformRole, "super_admin"),
        exists(db.select({ one: s.member.id }).from(s.member).where(and(eq(s.member.userId, s.users.id), eq(s.member.organizationId, organizationId)))),
      );
  const staff = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(inArray(s.users.role, STAFF_ROLES), eq(s.users.status, "active"), canSee));
  const channels = rest.channels ?? (rest.event ? EVENTS[rest.event].channels : undefined);
  const rows = staff.map((u) => ({
    ...rest,
    recipientId: u.id,
    channels,
    // Keep this suffix: already-queued rows were keyed with it.
    dedupeKey: rest.dedupeKey ? `${rest.dedupeKey}:u${u.id}` : undefined,
  }));
  if (emailViaRelay()) await enqueueViaRelay(db, rows as never);
  else await enqueueMany(db, rows);
  await signalOutbox();
}

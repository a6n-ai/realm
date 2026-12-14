import { eq } from "drizzle-orm";
import { makePublicId } from "@foundry/database";
import { planOutboxRows, type EnqueueInput } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appEvent } from "@/db/d1/schema/wallet";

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
  const planned = planOutboxRows([{ event: n.event, ...(n.recipientId ? { recipientId: n.recipientId } : {}), ...(n.recipientEmail ? { recipientEmail: n.recipientEmail } : {}), title: n.title, body: n.body, kind: n.kind, href: n.href, data: n.data, dedupeKey: n.dedupeKey, attachments: n.attachments, channels: ["email"] } as unknown as EnqueueInput], {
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

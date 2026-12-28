// What happens to each webhook from Meta. The number is shared with the team, so anything outside an open menu gets no reply, no row
// and no log line. Never log an error object here: database errors carry the message, the phone number and our reply.
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { verifyLeadgenSignature } from "@foundry/meta-pixel";
import { db as appDb, type Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { publicOrigin } from "@/lib/routing/apex";
import { getSupportHoursD1 } from "@/lib/settings/config.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { publicHoursText } from "@/lib/support/support-hours";
import { markDisconnected, serviceState, type ServiceState } from "./config.d1";
import { asksForMenu, parseWebhook, type Incoming } from "./incoming";
import { sendReply, WhatsAppSendError } from "./meta-api";
import { unconfirmedReply, websitePointer, withMenuButton, type Reply } from "./replies";
import { route } from "./router.d1";
import { closing, forgetting, onTeamReply, openMenu, personIds, readMenu, withPerson } from "./session.d1";

const DAY_MS = 86_400_000;
const KEEP_MS = 30 * DAY_MS;
const REPLIES_A_DAY = 30;
/** `kind` of a row answered with the website pointer instead of the menu. */
const POINTER = "pointer";

const log = createLogger("whatsapp-service");

/** `endMenu`: this reply is the last one, so the menu closes as soon as it is stored, even if sending it fails. */
export type Hooks = { applying(): Promise<void>; endMenu(): void };
export type Handler = (m: Incoming, h: Hooks) => Promise<Reply>;
export type ProcessDeps = { handle: Handler; send(to: string, r: Reply): Promise<{ sentId: string }>; off: boolean; now?: number };

type StoredReply = { reply: Reply; end: boolean };

async function look(db: Db, m: Incoming, at: number, off: boolean, now: number) {
  const [row] = await db
    .select({ status: s.whatsappMessages.status, reply: s.whatsappMessages.reply })
    .from(s.whatsappMessages)
    .where(eq(s.whatsappMessages.messageId, m.messageId))
    .limit(1);
  // A recorded message is always finished, even if the menu closed since.
  if (row) return { row, wanted: true };
  // Meta can deliver late and out of order, so what counts is when it was written: a start message must not undo a later
  // closing, and nothing written before the menu opened belongs to it.
  const menu = await readMenu(db, personIds(m), now);
  return { row, wanted: asksForMenu(m, now) ? at >= menu.closedAt : !off && menu.open && at >= menu.openedAt };
}

export async function processMessage(db: Db, m: Incoming, d: ProcessDeps): Promise<"done" | "duplicate" | "capped" | "ignored"> {
  const now = d.now ?? Date.now();
  // Meta retries for days, but a reply is only allowed within 24 hours.
  if (now - m.at > DAY_MS) return "ignored";
  // A time from the future would make every later team reply look old.
  const at = Math.min(m.at, now);
  // Decided once before the lease, because taking a lease writes a row with the person's identifier.
  const before = await look(db, m, at, d.off, now);
  if (!before.wanted) return "ignored";
  if (before.row?.status === "done") return "duplicate";
  return withPerson(m, async (still) => {
    const { row, wanted } = await look(db, m, at, d.off, now);
    if (!wanted) return "ignored";
    if (row?.status === "done") return "duplicate";

    let pointer = d.off;
    if (!row) {
      const recent = await db
        .select({ kind: s.whatsappMessages.kind })
        .from(s.whatsappMessages)
        .where(and(inArray(s.whatsappMessages.waUserId, personIds(m)), gt(s.whatsappMessages.receivedAt, now - DAY_MS)));
      pointer = d.off || recent.length >= REPLIES_A_DAY;
      if (pointer && recent.some((r) => r.kind === POINTER)) return "capped";
      if (!d.off) await openMenu(db, personIds(m), now, at);
      await record(db, m, pointer, now);
    }

    const stored = row?.status === "applied" ? (row.reply as StoredReply) : await answer(db, m, d.handle, { pointer, interrupted: row?.status === "applying", still, now, at });
    const { sentId } = await d.send(m.phone ?? m.waUserId, stored.reply);
    await db.update(s.whatsappMessages).set({ status: "done", sentId, reply: null }).where(eq(s.whatsappMessages.messageId, m.messageId));
    return "done";
  });
}

async function record(db: Db, m: Incoming, pointer: boolean, now: number): Promise<void> {
  const old = now - KEEP_MS;
  await db.batch([
    db.insert(s.whatsappMessages).values({
      messageId: m.messageId,
      waUserId: m.waUserId,
      kind: pointer ? POINTER : m.kind,
      // A pointer needs no handler, so a retry only has to send it.
      ...(pointer ? { status: "applied" as const, reply: pointerReply() } : { status: "received" as const }),
      receivedAt: now,
    }),
    db.delete(s.whatsappMessages).where(lt(s.whatsappMessages.receivedAt, old)),
    ...forgetting(db, old, now),
  ]);
}

const pointerReply = (): StoredReply => ({ reply: websitePointer(publicOrigin()), end: false });

/** Works out the reply and stores it, so a failed send can be repeated without doing the change again. */
async function answer(
  db: Db,
  m: Incoming,
  handle: Handler,
  c: { pointer: boolean; interrupted: boolean; still: () => Promise<boolean>; now: number; at: number },
): Promise<StoredReply> {
  const mine = eq(s.whatsappMessages.messageId, m.messageId);
  let applying = false;
  let end = false;
  const hooks: Hooks = {
    async applying() {
      if (applying) return;
      // Only one run may start the change: if ours stalled and a retry took over, the row has moved on.
      const moved = (await c.still())
        ? await db.update(s.whatsappMessages).set({ status: "applying" }).where(and(mine, eq(s.whatsappMessages.status, "received"))).returning({ id: s.whatsappMessages.id })
        : [];
      if (moved.length === 0) throw new Error("Another run is handling this WhatsApp message");
      applying = true;
    },
    endMenu() {
      end = true;
    },
  };

  let stored: StoredReply;
  if (c.interrupted) stored = { reply: unconfirmedReply(c.now), end: false };
  else if (c.pointer) stored = pointerReply();
  else {
    try {
      const reply = await handle(m, hooks);
      stored = { reply, end };
    } catch (e) {
      // A refusal comes before anything is written, so it is an answer even after applying().
      if (!(e instanceof ValidationError || e instanceof NotFoundError)) throw e;
      stored = { reply: withMenuButton(e.message, c.now), end: false };
    }
  }
  if (!(await c.still())) throw new Error("Another run is handling this WhatsApp message");
  const keep = db
    .update(s.whatsappMessages)
    .set({ status: "applied", reply: stored, ...(c.pointer && !c.interrupted ? { kind: POINTER } : {}) })
    .where(mine);
  // Closed here rather than after sending: if that fails, the customer's next words are already for the team.
  if (stored.end) await db.batch([keep, closing(db, personIds(m), c.at)]);
  else await keep;
  return stored;
}

/** Logs a failure by name only, plus the two numbers a failed send carries. */
async function step<T>(name: string, run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    const send = e instanceof WhatsAppSendError ? { status: e.status, code: e.code } : {};
    log.error({ step: name, error: e instanceof Error ? e.name : "unknown", ...send }, "whatsapp webhook step failed");
    return { ok: false };
  }
}

/** The menu itself. Its settings are read here, so an ignored chat costs nothing more. */
const menuHandler = (now?: number): Handler => async (m, h) => {
  const [{ timezone }, hours] = await Promise.all([getAppSettingsD1(appDb, now), getSupportHoursD1(appDb)]);
  const calendar = { ...d1CalendarDeps(appDb), source: "whatsapp" as const };
  return route(appDb, m, h, { calendar, siteUrl: publicOrigin(), timezone, hours: publicHoursText(hours, timezone), now });
};

export async function handleWhatsAppWebhook(
  raw: string,
  signature: string | null,
  handle?: Handler,
  f: typeof fetch = fetch,
  now?: number,
): Promise<{ status: 200 | 400 | 401 | 500 | 503 }> {
  const settings = await step<ServiceState>("settings", () => serviceState(appDb));
  if (!settings.ok) return { status: 500 };
  const state = settings.value;
  // verifyLeadgenSignature accepts everything without a secret, so never reach it without one.
  if (state.state === "unset" || !state.appSecret) return { status: 503 };
  if (!verifyLeadgenSignature(raw, signature, state.appSecret)) return { status: 401 };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400 };
  }

  const { messages, teamReplies, disconnected } = parseWebhook(body, state.phoneNumberId);
  const deps: ProcessDeps = { handle: handle ?? menuHandler(now), send: (to, reply) => sendReply(state, to, reply, f), off: state.state === "off" || !!disconnected, now };
  let ok = true;
  // One at a time, in the order they were written. In the same second, or without a time, a team reply comes last. A failure is retried by Meta, and what already finished is then a duplicate.
  if (disconnected) ok = (await step("disconnect", () => markDisconnected(appDb, disconnected))).ok && ok;
  const events = [
    ...messages.map((m) => ({ at: m.at, name: "message", run: (): Promise<unknown> => processMessage(appDb, m, deps) })),
    ...teamReplies.map((r) => ({ at: r.at || Number.MAX_SAFE_INTEGER, name: "team reply", run: (): Promise<unknown> => onTeamReply(appDb, r, now) })),
  ].sort((a, b) => a.at - b.at);
  for (const e of events) ok = (await step(e.name, e.run)).ok && ok;
  return { status: ok ? 200 : 500 };
}

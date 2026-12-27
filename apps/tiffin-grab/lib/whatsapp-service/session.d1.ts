// Whether the menu is open for a person. While it is closed the chat belongs to the team.
import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { withLease } from "@/lib/orders/order-lock.d1";
import type { TeamReply } from "./incoming";

const MENU_MS = 30 * 60_000;
// A closed menu keeps its row, with `open_until` set to minus the time it closed.

/** One identifier, or all those known for one person. */
type Who = string | string[];
const list = (who: Who) => (typeof who === "string" ? [who] : who);

/**
 * Meta may name a person by user ID, by phone number, or by both. The menu is kept under each identifier we were given, so a
 * team reply that carries only one of them still closes it.
 */
export const personIds = (p: { waUserId: string; phone?: string | null }): string[] => [...new Set([p.waUserId, ...(p.phone ? [p.phone] : [])])];

/** One thing at a time per person, whichever identifier it came with. Sorted, so two holders cannot wait on each other. */
export function withPerson<T>(p: { waUserId: string; phone?: string | null }, fn: (still: () => Promise<boolean>) => Promise<T>): Promise<T> {
  const hold = ([id, ...rest]: string[], held: () => Promise<boolean>): Promise<T> =>
    id === undefined ? fn(held) : withLease(`wa:${id}`, (still) => hold(rest, async () => (await still()) && held()));
  return hold(personIds(p).sort(), async () => true);
}

export async function isOpen(db: Db, who: Who, now = Date.now()): Promise<boolean> {
  const rows = await db.select({ openUntil: s.whatsappSessions.openUntil }).from(s.whatsappSessions).where(inArray(s.whatsappSessions.waUserId, list(who)));
  const until = Math.max(0, ...rows.map((r) => r.openUntil));
  // Closed under another of the person's identifiers since it was last opened.
  const closedSince = rows.some((r) => r.openUntil < 0 && -r.openUntil >= until - MENU_MS);
  return until > now && !closedSince;
}

export async function openMenu(db: Db, who: Who, now = Date.now()): Promise<void> {
  const openUntil = now + MENU_MS;
  await db
    .insert(s.whatsappSessions)
    .values(list(who).map((waUserId) => ({ waUserId, openUntil })))
    .onConflictDoUpdate({ target: s.whatsappSessions.waUserId, set: { openUntil } });
}

/** Not awaited here, so it can also go into a batch. */
export const closing = (db: Db, who: Who, now: number) =>
  db.update(s.whatsappSessions).set({ openUntil: -now }).where(inArray(s.whatsappSessions.waUserId, list(who)));

export async function closeMenu(db: Db, who: Who, now = Date.now()): Promise<void> {
  await closing(db, who, now);
}

/** The team answered: the menu steps aside, unless this is our own reply echoed back. */
export async function onTeamReply(db: Db, r: TeamReply, now = Date.now()): Promise<void> {
  const ids = personIds(r);
  // Checked before the lease, because taking one writes a row and most team chats have nothing to do with the menu.
  if (!(await isOpen(db, ids, now))) return;
  await withPerson(r, async () => {
    const [ours] = await db
      .select({ id: s.whatsappMessages.id })
      .from(s.whatsappMessages)
      .where(eq(s.whatsappMessages.sentId, r.messageId))
      .limit(1);
    if (!ours) await closeMenu(db, ids, now);
  });
}

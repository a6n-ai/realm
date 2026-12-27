// Whether the menu is open for a person. While it is closed the chat belongs to the team.
import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { withLease } from "@/lib/orders/order-lock.d1";
import type { TeamReply } from "./incoming";

const MENU_MS = 30 * 60_000;
/** `open_until` of a menu that was closed rather than left to run out. */
const CLOSED = 0;
const LEASE = "wa:";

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
    id === undefined ? fn(held) : withLease(`${LEASE}${id}`, (still) => hold(rest, async () => (await still()) && held()));
  return hold(personIds(p).sort(), async () => true);
}

type Menu = { open: boolean; openedAt: number; closedAt: number };

/** All rows of one person count as one menu: the latest opening against the latest closing. */
export async function readMenu(db: Db, who: Who, now: number): Promise<Menu> {
  const t = s.whatsappSessions;
  const rows = await db.select({ openUntil: t.openUntil, openedAt: t.openedAt, closedAt: t.closedAt }).from(t).where(inArray(t.waUserId, list(who)));
  const openedAt = Math.max(0, ...rows.map((r) => r.openedAt));
  const closedAt = Math.max(0, ...rows.map((r) => r.closedAt ?? 0));
  // Meta's times are whole seconds. When both fall in the same one, a row still marked closed says the closing came last.
  const closedLast = closedAt > openedAt || rows.some((r) => r.openUntil === CLOSED && r.closedAt === openedAt);
  return { open: rows.some((r) => r.openUntil > now) && !closedLast, openedAt, closedAt };
}

export const isOpen = async (db: Db, who: Who, now = Date.now()): Promise<boolean> => (await readMenu(db, who, now)).open;

/** Opens the menu, or extends an open one. `at` is when the person wrote; only a real opening records it. */
export async function openMenu(db: Db, who: Who, now = Date.now(), at = now): Promise<void> {
  const menu = await readMenu(db, who, now);
  const set = { openUntil: now + MENU_MS, openedAt: menu.open ? menu.openedAt : at, closedAt: menu.closedAt || null };
  await db
    .insert(s.whatsappSessions)
    .values(list(who).map((waUserId) => ({ waUserId, ...set })))
    .onConflictDoUpdate({ target: s.whatsappSessions.waUserId, set });
}

/** Closes unless the menu was opened after `at`. Not awaited here, so it can also go into a batch. */
export function closing(db: Db, who: Who, at: number) {
  const t = s.whatsappSessions;
  return db
    .update(t)
    .set({ openUntil: CLOSED, closedAt: sql`max(coalesce(${t.closedAt}, 0), ${at})` })
    .where(and(inArray(t.waUserId, list(who)), lte(t.openedAt, at)));
}

export async function closeMenu(db: Db, who: Who, at = Date.now()): Promise<void> {
  await closing(db, who, at);
}

/** The team answered: the menu steps aside, unless it was opened after that reply or this is our own reply echoed back. */
export async function onTeamReply(db: Db, r: TeamReply, now = Date.now()): Promise<void> {
  const ids = personIds(r);
  /** The closing time, or null when there is nothing to close. */
  const closeAt = async () => {
    const menu = await readMenu(db, ids, now);
    // Without a time, or with one from the future, count it as sent now: a wrong time must never keep the menu talking.
    const latest = Math.max(now, menu.openedAt);
    const at = r.at > 0 ? Math.min(r.at, latest) : latest;
    return menu.open && at >= menu.openedAt ? at : null;
  };
  // Checked before the lease, because taking one writes a row and most team chats have nothing to do with the menu.
  if ((await closeAt()) === null) return;
  await withPerson(r, async () => {
    const [ours] = await db
      .select({ id: s.whatsappMessages.id })
      .from(s.whatsappMessages)
      .where(eq(s.whatsappMessages.sentId, r.messageId))
      .limit(1);
    const at = await closeAt();
    if (!ours && at !== null) await closeMenu(db, ids, at);
  });
}

/** Statements that delete what nobody has touched since `old`. A lease that is held stays. */
export function forgetting(db: Db, old: number, now: number) {
  const t = s.whatsappSessions;
  const l = s.runtimeLeases;
  return [
    db.delete(t).where(and(lt(t.openUntil, old), lt(t.openedAt, old), or(isNull(t.closedAt), lt(t.closedAt, old)))),
    db.delete(s.whatsappCodes).where(lt(s.whatsappCodes.expiresAt, old)),
    // ";" follows ":", so this is every key that starts with "wa:".
    db.delete(l).where(and(gte(l.key, LEASE), lt(l.key, "wa;"), lt(l.updatedAt, old), or(isNull(l.expiresAt), lt(l.expiresAt, now)))),
  ] as const;
}

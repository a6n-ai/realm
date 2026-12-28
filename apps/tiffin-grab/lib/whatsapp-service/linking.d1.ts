// Connects a WhatsApp user to a customer account. Nobody ever checked the phone saved on an account, so a matching number proves
// nothing: only a code mailed to the account's address links it. Asking for a code must look the same whether or not an account was
// found, and no error leaving this file may carry a code, an address or a number (database errors list the statement's values).
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, exists, gt, inArray, like, lt, not, or, sql, type SQL } from "drizzle-orm";
import { makePublicId } from "@foundry/database";
import { normalizeEmail, OTP_LENGTH, OTP_TTL_SECONDS, Role } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { allowHourly } from "@/lib/auth/otp-throttle.d1";
import { BRAND_NAME } from "@/lib/brand";
import { toE164 } from "@/lib/caravan/map";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
import { authSecret } from "@/lib/runtime/env";

const TTL_MS = OTP_TTL_SECONDS * 1000;
const TRIES = 5;
const PER_WHATSAPP = 3;
const PER_ACCOUNT = 6;
const newLinkId = makePublicId("wsl");

export type Link = { userId: string; name: string | null; orderId: string | null };
type Asker = { waUserId: string; phone: string | null; email?: string };

const links = s.whatsappLinks;
const codes = s.whatsappCodes;
const activeCustomer = and(eq(s.users.role, Role.USER), eq(s.users.status, "active"))!;

function key(): Buffer {
  const secret = authSecret("whatsapp-link");
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return createHash("sha256").update(`whatsapp-link:${secret}`).digest();
}
const sign = (k: Buffer, text: string): string => createHmac("sha256", k).update(text).digest("hex");
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function guarded<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    // No cause: it would carry what this wrapper is here to drop.
    throw new Error(`WhatsApp linking failed: ${what}`);
  }
}

export function findLink(db: Db, waUserId: string, _now?: number): Promise<Link | null> {
  return guarded("read link", async () => {
    const [row] = await db
      .select({ userId: links.userId, name: s.users.name, orderId: links.orderId })
      .from(links)
      .innerJoin(s.users, eq(s.users.id, links.userId))
      .where(and(eq(links.waUserId, waUserId), activeCustomer))
      .limit(1);
    return row ?? null;
  });
}

/** Whether any WhatsApp user is connected to this account. */
export function isLinked(db: Db, userId: string): Promise<boolean> {
  return guarded("read link", async () => {
    const [row] = await db.select({ id: links.id }).from(links).where(eq(links.userId, userId)).limit(1);
    return !!row;
  });
}

/** The one active customer this address or number belongs to. */
async function findAccount(db: Db, who: Asker): Promise<{ id: string; email: string } | null> {
  const columns = { id: s.users.id, email: s.users.email, phone: s.users.phone };
  if (who.email !== undefined) {
    const [row] = await db.select(columns).from(s.users).where(and(eq(s.users.email, normalizeEmail(who.email)), activeCustomer)).limit(1);
    return row ?? null;
  }
  if (!who.phone) return null;
  // The app saves E.164, but older rows can hold other spellings, so compare after normalising. The last digits only narrow the read.
  const near = await db.select(columns).from(s.users).where(and(like(sql`trim(${s.users.phone})`, `%${who.phone.slice(-2)}`), activeCustomer));
  const found = near.filter((u) => toE164(u.phone) === `+${who.phone}`);
  return found.length === 1 ? found[0]! : null;
}

const live = (now: number): SQL => and(gt(codes.expiresAt, now), lt(codes.attempts, TRIES))!;
const liveCode = (now: number): SQL => and(eq(codes.waitingFor, "code"), live(now))!;

type Step = Pick<typeof codes.$inferInsert, "waitingFor" | "userId" | "codeHash">;
/** Puts the person at `step` with fresh tries, except where `keep` says their current row must stay. */
function startStep(db: Db, waUserId: string, step: Step, now: number, keep?: SQL) {
  const set = { userId: null, codeHash: null, ...step, attempts: 0, expiresAt: now + TTL_MS };
  return db.insert(codes).values({ waUserId, ...set }).onConflictDoUpdate({ target: codes.waUserId, set, setWhere: keep && not(keep) });
}

export async function requestCode(db: Db, who: Asker, now = Date.now()): Promise<void> {
  const k = key();
  await guarded("request code", async () => {
    // Without an account, or over a limit, the row holds no code, so every answer is wrong. Over a limit a code already sent stays valid.
    if (!(await allowHourly(db, `wa-code:${who.waUserId}`, PER_WHATSAPP, now))) {
      await startStep(db, who.waUserId, { waitingFor: "code" }, now, liveCode(now));
      return;
    }
    const account = await findAccount(db, who);
    // An unknown address or number is counted and remembered like an account, or the limits would tell the two apart.
    const target = account?.id ?? `none:${sign(k, who.email === undefined ? `phone:${who.phone}` : `email:${normalizeEmail(who.email)}`)}`;
    if (!(await allowHourly(db, `wa-code-account:${target}`, PER_ACCOUNT, now))) {
      await startStep(db, who.waUserId, { waitingFor: "code", userId: target }, now, and(liveCode(now), eq(codes.userId, target)));
      return;
    }
    if (!account) {
      await startStep(db, who.waUserId, { waitingFor: "code", userId: target }, now);
      return;
    }
    const otp = String(randomInt(10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
    // No dedupeKey: it is stored and sent beside the mail, so it must not name the code or the address.
    const mail = await noticeStatementsD1(
      db,
      { event: "whatsapp_link_code", recipientEmail: account.email, title: `Connect WhatsApp to your ${BRAND_NAME} account`, body: "", data: { otp } },
      { now },
    );
    await db.batch([startStep(db, who.waUserId, { waitingFor: "code", userId: target, codeHash: sign(k, `${who.waUserId}:${otp}`) }, now), ...mail] as never);
    await signalOutbox();
  });
}

export async function askForEmail(db: Db, waUserId: string, now = Date.now()): Promise<void> {
  await guarded("ask for email", async () => {
    await startStep(db, waUserId, { waitingFor: "email" }, now);
  });
}

/** What the next message answers. Null once the time or the tries are used up. */
export function pendingStep(db: Db, waUserId: string, now = Date.now()): Promise<"email" | "code" | null> {
  return guarded("read step", async () => {
    const [row] = await db.select({ waitingFor: codes.waitingFor }).from(codes).where(and(eq(codes.waUserId, waUserId), live(now))).limit(1);
    return row?.waitingFor ?? null;
  });
}

/** Whether this person's latest step was a code, expired and used-up ones included. A row exists with or without an account. */
export function askedForCode(db: Db, waUserId: string): Promise<boolean> {
  return guarded("read step", async () => {
    const [row] = await db.select({ id: codes.id }).from(codes).where(and(eq(codes.waUserId, waUserId), eq(codes.waitingFor, "code"))).limit(1);
    return !!row;
  });
}

export async function submitCode(db: Db, who: { waUserId: string; phone: string | null }, code: string, now = Date.now()): Promise<"linked" | "wrong" | "expired"> {
  const given = sign(key(), `${who.waUserId}:${code.replace(/\s/g, "")}`);
  return guarded("submit code", async () => {
    // Counted before it is compared, so guesses sent at the same time cannot share one try.
    const [row] = await db
      .update(codes)
      .set({ attempts: sql`${codes.attempts} + 1` })
      .where(and(eq(codes.waUserId, who.waUserId), liveCode(now)))
      .returning({ codeHash: codes.codeHash });
    if (!row) return "expired";
    if (!row.codeHash || !same(row.codeHash, given)) return "wrong";
    try {
      return await link(db, who, given, now);
    } catch (e) {
      // The code was right and is still there: give the try back, so a retry can finish.
      await db.update(codes).set({ attempts: sql`${codes.attempts} - 1` }).where(and(eq(codes.waUserId, who.waUserId), eq(codes.codeHash, given))).catch(() => {});
      throw e;
    }
  });
}

/** Uses up the code and writes the link in one batch, replacing any link of this WhatsApp user or this account. */
async function link(db: Db, who: { waUserId: string; phone: string | null }, codeHash: string, now: number): Promise<"linked" | "wrong" | "expired"> {
  const mine = and(eq(codes.waUserId, who.waUserId), eq(codes.codeHash, codeHash))!;
  // Every statement checks again that the code is unused and its account still an active customer.
  const account = db.select({ id: s.users.id }).from(codes).innerJoin(s.users, eq(s.users.id, codes.userId)).where(and(mine, activeCustomer));
  const [waiting, , , linked] = await db.batch([
    db.select({ id: codes.id }).from(codes).where(mine),
    db.delete(links).where(and(eq(links.waUserId, who.waUserId), exists(account))),
    db.delete(links).where(inArray(links.userId, account)),
    db
      .insert(links)
      .select(
        db
          .select({
            id: sql<string>`${newLinkId()}`.as("id"),
            createdAt: sql<number>`${now}`.as("created_at"),
            createdBy: sql<string | null>`null`.as("created_by"),
            waUserId: codes.waUserId,
            userId: s.users.id,
            phone: sql<string | null>`${who.phone}`.as("phone"),
            orderId: sql<string | null>`null`.as("order_id"),
          })
          .from(codes)
          .innerJoin(s.users, eq(s.users.id, codes.userId))
          .where(and(mine, activeCustomer)) as never,
      )
      .returning({ id: links.id }),
    // This code and every other one for the account: one asked for earlier from another WhatsApp must not take the link over.
    db.delete(codes).where(inArray(codes.userId, account)),
  ]);
  if (linked.length) return "linked";
  // Another message used the code first, or the account was closed since the mail, which reads like no account.
  return waiting.length ? "wrong" : "expired";
}

/**
 * Disconnects, and forgets the chosen plan and every code still waiting: that WhatsApp user's own, and any for the account no matter
 * who asked, or its holder could connect right after.
 */
export async function unlink(db: Db, by: { userId: string } | { waUserId: string }): Promise<void> {
  await guarded("unlink", async () => {
    const mine = "waUserId" in by ? eq(links.waUserId, by.waUserId) : eq(links.userId, by.userId);
    const own = "waUserId" in by ? eq(codes.waUserId, by.waUserId) : eq(codes.userId, by.userId);
    const linkedTo = or(
      inArray(codes.waUserId, db.select({ id: links.waUserId }).from(links).where(mine)),
      inArray(codes.userId, db.select({ id: links.userId }).from(links).where(mine)),
    );
    // Codes first: finding them needs the link.
    await db.batch([db.delete(codes).where(or(own, linkedTo)), db.delete(links).where(mine)]);
  });
}

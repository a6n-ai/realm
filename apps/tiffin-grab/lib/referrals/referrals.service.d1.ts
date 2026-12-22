// D1 sibling of referrals.service.ts. The two PG transactions that locked the user (attach on sign-in, staff attach) are one guarded batch each:
// the decision is read first, then the batch re-checks "not referred yet", "no referring back" and "no new paid order" inside itself, and a
// tripped guard re-decides from fresh rows. The reward itself is referrals.d1 (claim + idempotent credits), which is replay safe.
//
// Authorization: the customer's own attach acts on `userId` (the session's), nothing else. Everything staff-facing takes a required `visible`
// and sees only customers in those organizations (an order or a membership there); an empty list sees nothing.
import { ConflictError } from "@/lib/errors";
import { makePublicId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { commit, guard, type Stmt } from "@/lib/menu/batch.d1";
import { hasPaidOrder } from "@/lib/orders/paid-history.d1";
import { WP_PREFIX } from "@/lib/orders/wordpress-import";
import { CAPTURED } from "@/lib/payments/status";
import { awardReferral, type ReferralConfig } from "@/lib/referrals/referrals.d1";
import { normalizeReferralCode, readReferralCookie } from "@/lib/referrals/cookie";
import type { ReferralSettings } from "@/lib/referrals/referral-settings.pure";
import { isCustomerRole } from "@/lib/roles";
import { assertCustomerReachable, assertCustomerVisible, customerReachable, customerVisible } from "@/lib/tenant/customer-scope.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import type { AwardableOrder } from "@/lib/wallet/wallet.d1";

export type AttachResult = "attached" | "unknown_code" | "self" | "not_eligible" | "already";
export type StaffAttachResult =
  | { result: "attached"; friend: number; referrer: number; skipped?: string }
  | { result: Exclude<AttachResult, "attached"> | "repeat_customer" };
export type ReferralFriendStatus = "joined" | "ordered" | "rewarded" | "reversed";

export { normalizeReferralCode };

// No 0/O, 1/I/L: codes get read out loud and typed from screenshots.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const newReferralId = makePublicId("ref");
const newActivityId = makePublicId("oac");

function newCode(): string {
  const rnd = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  return Array.from(rnd, (n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join("");
}

const isCodeClash = (e: unknown) => /UNIQUE constraint failed/i.test(`${(e as Error)?.message ?? e} ${(e as { cause?: { message?: string } })?.cause?.message ?? ""}`);
const changed = () => new ConflictError("This account just changed. Try again.");

const capturedList = sql.join(CAPTURED.map((x) => sql`${x}`), sql`, `);
const capturedRaw = CAPTURED.map((x) => `'${x.replace(/'/g, "''")}'`).join(", ");
/** The one definition of "not a new customer" (paid-history.d1), as a guard condition over a user id parameter. */
const NO_PAID_ORDER = `NOT EXISTS (SELECT 1 FROM orders o LEFT JOIN payments p ON p.order_id = o.id WHERE o.user_id = ? AND (p.status IN (${capturedRaw}) OR o.deployment_id LIKE '${WP_PREFIX}%'))`;

/** The customer's share code, made the first time it's needed. */
export async function getOrCreateReferralCode(db: Db, userId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [row] = await db.all<{ code: string | null }>(sql`select referral_code as code from users where id = ${userId}`);
    if (row?.code) return row.code;
    try {
      await db.run(sql`update users set referral_code = ${newCode()}, updated_at = ${Date.now()} where id = ${userId} and referral_code is null`);
    } catch (e) {
      // Another customer holds that code: roll again.
      if (!isCodeClash(e)) throw e;
    }
  }
  throw new Error("Could not make a referral code");
}

/** First name only: it goes on the public share card and link preview. */
function publicFirstName(name: string | null): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || first.length > 16) return null;
  return first[0]!.toUpperCase() + first.slice(1);
}

/** Only an active customer account can refer; staff codes don't exist for this. */
export async function findReferrerByCode(db: Db, raw: string): Promise<{ id: string; publicId: string; firstName: string | null } | null> {
  const code = normalizeReferralCode(raw);
  if (!code) return null;
  const [row] = await db.all<{ id: string; name: string | null }>(sql`select id, name from users where referral_code = ${code} and role = 'user' and status = 'active' limit 1`);
  return row ? { id: row.id, publicId: row.id, firstName: publicFirstName(row.name) } : null;
}

/** A referred customer whose friend reward is not paid yet: who referred them (first name only). */
export async function pendingFriendGift(db: Db, userId: string): Promise<{ from: string | null } | null> {
  const [row] = await db.all<{ name: string | null }>(sql`
    select u.name from referrals r join users u on u.id = r.referrer_user_id where r.referred_user_id = ${userId} and r.status in ('joined', 'ordered') limit 1`);
  return row ? { from: publicFirstName(row.name) } : null;
}

/**
 * Sign-in hook body. Only the browser's own cookie counts: nothing stored on the account, so a code planted on a pre-registered email
 * can't ride along when the real owner later verifies.
 */
export async function attachOnSignIn(db: Db, userId: string, headers: Headers | null | undefined, fx: { now?: number } = {}): Promise<AttachResult | null> {
  const code = readReferralCookie(headers);
  return code ? attachReferral(db, userId, code, fx) : null;
}

type Me = { role: string; referredBy: string | null; verified: number };

/** Links a signing-in customer to the referrer behind `rawCode`. Set once, never moved. */
export async function attachReferral(db: Db, userId: string, rawCode: string, fx: { now?: number } = {}): Promise<AttachResult> {
  const referrer = await findReferrerByCode(db, rawCode);
  for (let attempt = 0; attempt < 3; attempt++) {
    const [me] = await db.all<Me>(sql`select role, referred_by_user_id as referredBy, email_verified as verified from users where id = ${userId}`);
    if (!me) return "not_eligible";
    if (me.referredBy != null) return "already";
    // Only an account its owner has signed in to: a pre-registered, never-verified email can't be claimed before the real person shows up.
    if (!isCustomerRole(me.role) || !me.verified) return "not_eligible";
    if (!referrer) return "unknown_code";
    if (referrer.id === userId) return "self";
    if (await hasPaidOrder(db, userId)) return "not_eligible";
    // No referring back the person who referred you: a 2-cycle pays both twice.
    const [back] = await db.all<{ by: string | null }>(sql`select referred_by_user_id as by from users where id = ${referrer.id}`);
    if (back?.by === userId) return "not_eligible";

    const now = fx.now ?? Date.now();
    try {
      await commit(db, [
        guard("EXISTS (SELECT 1 FROM users WHERE id = ? AND referred_by_user_id IS NULL)", [userId]),
        guard(NO_PAID_ORDER, [userId]),
        guard("NOT EXISTS (SELECT 1 FROM users WHERE id = ? AND referred_by_user_id = ?)", [referrer.id, userId]),
        attachStmt(db, userId, referrer.id, now),
        referralStmt(db, referrer.id, userId, now),
      ], changed);
    } catch (e) {
      // Something moved between the read and the write: decide again from the fresh rows.
      if (e instanceof ConflictError) continue;
      throw e;
    }
    return "attached";
  }
  return "not_eligible";
}

const attachStmt = (db: Db, userId: string, referrerId: string, now: number): Stmt =>
  ({ sql: "UPDATE users SET referred_by_user_id = ?, updated_at = ? WHERE id = ? AND referred_by_user_id IS NULL", params: [referrerId, now, userId] });
const referralStmt = (_db: Db, referrerId: string, userId: string, now: number): Stmt =>
  ({ sql: "INSERT INTO referrals (id, created_at, updated_at, referrer_user_id, referred_user_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (referred_user_id) DO NOTHING", params: [newReferralId(), now, now, referrerId, userId] });

type Paid = { paymentId: string | null; orderId: string; deploymentId: string; userId: string; /** Integer cents: raw SQL sees the stored value, not the "12.50" the ORM shows. */ total: number; pricingSnapshot: string | null; payStatus: string | null; createdAt: number };

async function paidHistory(db: Db, userId: string): Promise<Paid[]> {
  return db.all<Paid>(sql`
    select p.id as paymentId, o.id as orderId, o.deployment_id as deploymentId, o.user_id as userId, o.total as total, o.pricing_snapshot as pricingSnapshot, p.status as payStatus, o.created_at as createdAt
    from orders o left join payments p on p.order_id = o.id
    where o.user_id = ${userId} and (p.status in (${capturedList}) or o.deployment_id like ${WP_PREFIX + "%"})
    order by o.created_at`);
}

/** A real card capture is re-checked inside the credit, so a refund between the read and the write pays nothing. */
const requirePaidOf = (p: Paid) => (p.paymentId && p.payStatus === "paid" ? p.paymentId : undefined);

const asAwardable = (p: Paid): AwardableOrder => ({ id: p.orderId, deploymentId: p.deploymentId, userId: p.userId, total: (p.total / 100).toFixed(2), pricingSnapshot: p.pricingSnapshot ? (JSON.parse(p.pricingSnapshot) as { taxTotal?: number }) : null });

/**
 * Staff vouch for the account, so it may already have its FIRST paid order, which qualifies and pays now. A second paid order or imported
 * WordPress history means they were never a new customer. `actor.visible` is required: staff reach only customers of their organizations.
 * `config` is the referral payout settings (read by the caller). A crash after the link but before the payout is finished by pressing it again.
 */
export async function staffAttachReferral(
  db: Db,
  actor: { id: string | null; visible: Visible },
  customerId: string,
  rawCode: string,
  fx: { config(): Promise<ReferralConfig>; now?: number },
): Promise<StaffAttachResult> {
  await assertCustomerVisible(db, customerId, actor.visible);
  const referrer = await findReferrerByCode(db, rawCode);
  for (let attempt = 0; attempt < 3; attempt++) {
    const [me] = await db.all<Pick<Me, "role" | "referredBy">>(sql`select role, referred_by_user_id as referredBy from users where id = ${customerId}`);
    if (!me || !isCustomerRole(me.role)) return { result: "not_eligible" };
    const history = await paidHistory(db, customerId);
    const first = history[0];
    if (me.referredBy != null) {
      // Linked already: only a link to this very referrer whose payout never landed is finished here.
      if (referrer && me.referredBy === referrer.id && first) {
        const [ref] = await db.all<{ status: string }>(sql`select status from referrals where referred_user_id = ${customerId}`);
        if (ref?.status === "joined" && history.length === 1) return { result: "attached", ...(await awardReferral(db, asAwardable(first), first.payStatus, await fx.config(), requirePaidOf(first))) };
      }
      return { result: "already" };
    }
    if (!referrer) return { result: "unknown_code" };
    if (referrer.id === customerId) return { result: "self" };
    const [back] = await db.all<{ by: string | null }>(sql`select referred_by_user_id as by from users where id = ${referrer.id}`);
    if (back?.by === customerId) return { result: "not_eligible" };
    if (history.length > 1 || (first && first.deploymentId.startsWith(WP_PREFIX))) return { result: "repeat_customer" };
    // A refunded first order can't qualify, and a later one would be their second.
    if (first && first.payStatus === "refunded") return { result: "repeat_customer" };

    const now = fx.now ?? Date.now();
    const stmts: Stmt[] = [
      guard("EXISTS (SELECT 1 FROM users WHERE id = ? AND referred_by_user_id IS NULL)", [customerId]),
      guard("NOT EXISTS (SELECT 1 FROM users WHERE id = ? AND referred_by_user_id = ?)", [referrer.id, customerId]),
      // The paid history is the one just read: a payment landing in between sends this round back to decide again.
      guard(`(SELECT count(*) FROM orders o LEFT JOIN payments p ON p.order_id = o.id WHERE o.user_id = ? AND (p.status IN (${capturedRaw}) OR o.deployment_id LIKE '${WP_PREFIX}%')) = ?`, [customerId, history.length]),
      attachStmt(db, customerId, referrer.id, now),
      referralStmt(db, referrer.id, customerId, now),
    ];
    if (first) {
      stmts.push({
        sql: "INSERT INTO order_activities (id, created_at, order_id, type, note, created_by) VALUES (?, ?, ?, 'note', ?, ?)",
        params: [newActivityId(), now, first.orderId, `Referral code ${normalizeReferralCode(rawCode)} added by staff`, actor.id],
      });
    }
    try {
      await commit(db, stmts, changed);
    } catch (e) {
      if (e instanceof ConflictError) continue;
      throw e;
    }
    // No paid order yet: the normal payment path pays both when it lands.
    if (!first) return { result: "attached", friend: 0, referrer: 0 };
    return { result: "attached", ...(await awardReferral(db, asAwardable(first), first.payStatus, await fx.config(), requirePaidOf(first))) };
  }
  return { result: "not_eligible" };
}

// ---- readers ----

/** "Priya Sharma" -> "Priya S.": the friends list shows no full names. */
function shortName(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A friend";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : parts[0]!;
}

export type ReferralSummary = {
  code: string;
  settings: ReferralSettings;
  totalCoins: number;
  friends: { name: string; status: ReferralFriendStatus; joinedAt: number }[];
  /** A customer who has no referrer and no paid order yet can add a friend's code on the Refer tab. */
  canEnterCode?: boolean;
};

/** The customer's own Refer tab: `userId` is the session's. */
export async function getReferralSummary(db: Db, userId: string, settings: ReferralSettings): Promise<ReferralSummary> {
  const code = await getOrCreateReferralCode(db, userId);
  const rows = await db.all<{ name: string | null; status: ReferralFriendStatus; referrerCoins: number; joinedAt: number }>(sql`
    select u.name, r.status, r.referrer_coins as referrerCoins, r.created_at as joinedAt
    from referrals r join users u on u.id = r.referred_user_id where r.referrer_user_id = ${userId} order by r.created_at desc`);
  const [me] = await db.all<Me>(sql`select role, referred_by_user_id as referredBy, email_verified as verified from users where id = ${userId}`);
  const history = await hasPaidOrder(db, userId);
  return {
    code,
    settings,
    totalCoins: rows.filter((r) => r.status !== "reversed").reduce((n, r) => n + r.referrerCoins, 0),
    friends: rows.map((r) => ({ name: shortName(r.name), status: r.status, joinedAt: Number(r.joinedAt) })),
    canEnterCode: me != null && isCustomerRole(me.role) && !!me.verified && me.referredBy == null && !history,
  };
}

export type ReferralListRow = {
  publicId: string;
  /** `publicId` is null for a referrer outside the viewer's clients. */ referrer: { publicId: string | null; name: string | null; email: string };
  friend: { publicId: string; name: string | null; email: string };
  status: ReferralFriendStatus;
  referrerCoins: number;
  friendCoins: number;
  skipReason: string | null;
  orderPublicId: string | null;
  createdAt: number;
};

/** Referrals whose friend is a customer of a visible organization. Page is 0-based. */
export async function listReferrals(db: Db, visible: Visible, opts: { status?: ReferralFriendStatus; search?: string; page: number; pageSize: number }): Promise<{ rows: ReferralListRow[]; total: number }> {
  if (noVisibleOrgs(visible)) return { rows: [], total: 0 };
  const q = opts.search?.trim();
  const like = `%${q}%`;
  const where = sql`${customerVisible(sql`f.id`, visible)}
    ${opts.status ? sql`and r.status = ${opts.status}` : sql``}
    ${q ? sql`and ((${customerVisible(sql`u.id`, visible)} and (u.name like ${like} or u.email like ${like} or u.phone like ${like})) or f.name like ${like} or f.email like ${like} or f.phone like ${like})` : sql``}`;
  const from = sql`from referrals r join users u on u.id = r.referrer_user_id join users f on f.id = r.referred_user_id left join orders o on o.id = r.qualifying_order_id`;
  const [rows, [counted]] = await Promise.all([
    db.all<{ id: string; rId: string; rName: string | null; rEmail: string; rSeen: number; fId: string; fName: string | null; fEmail: string; status: ReferralFriendStatus; referrerCoins: number; friendCoins: number; skipReason: string | null; orderId: string | null; createdAt: number }>(sql`
      select r.id, u.id as rId, u.name as rName, u.email as rEmail, (${customerVisible(sql`u.id`, visible)}) as rSeen, f.id as fId, f.name as fName, f.email as fEmail, r.status, r.referrer_coins as referrerCoins,
        r.friend_coins as friendCoins, r.skip_reason as skipReason, o.id as orderId, r.created_at as createdAt
      ${from} where ${where} order by r.created_at desc, r.id desc limit ${opts.pageSize} offset ${opts.page * opts.pageSize}`),
    db.all<{ total: number }>(sql`select count(*) as total ${from} where ${where}`),
  ]);
  return {
    total: Number(counted?.total ?? 0),
    rows: rows.map((r) => ({
      publicId: r.id,
      // A referrer outside the viewer's clients is not identified at all: no id, name or email, and the search never matched on them.
      referrer: r.rSeen ? { publicId: r.rId, name: r.rName, email: r.rEmail } : { publicId: null, name: null, email: "" },
      friend: { publicId: r.fId, name: r.fName, email: r.fEmail },
      status: r.status,
      referrerCoins: r.referrerCoins,
      friendCoins: r.friendCoins,
      skipReason: r.skipReason,
      orderPublicId: r.orderId,
      createdAt: Number(r.createdAt),
    })),
  };
}

export type ReferralFriendRow = { publicId: string; name: string | null; status: ReferralFriendStatus; referrerCoins: number; friendCoins: number; joinedAt: number };

/** Staff view of one customer's referrals; the customer must be one `visible` reaches. */
export async function getReferralInfo(db: Db, visible: Visible, userId: string): Promise<{
  referredBy: { publicId: string; name: string | null } | null;
  referredCount: number;
  code: string | null;
  friends: ReferralFriendRow[];
}> {
  await assertCustomerReachable(db, userId, visible);
  const [[by], [own], rows] = await Promise.all([
    db.all<{ publicId: string; name: string | null }>(sql`select r.id as publicId, r.name from users u join users r on r.id = u.referred_by_user_id where u.id = ${userId} and ${customerReachable(sql`r.id`, visible)}`),
    db.all<{ code: string | null }>(sql`select referral_code as code from users where id = ${userId}`),
    db.all<ReferralFriendRow>(sql`
      select u.id as publicId, u.name, r.status, r.referrer_coins as referrerCoins, r.friend_coins as friendCoins, r.created_at as joinedAt
      from referrals r join users u on u.id = r.referred_user_id where r.referrer_user_id = ${userId} and ${customerReachable(sql`u.id`, visible)} order by r.created_at desc`),
  ]);
  const friends = rows.map((r) => ({ ...r, joinedAt: Number(r.joinedAt) }));
  return { referredBy: by ?? null, referredCount: friends.length, code: own?.code ?? null, friends };
}

/** Discounts > Referrals stat cards, over the visible customers. Taken-back referrals count, but their coins don't. */
export async function referralStats(db: Db, visible: Visible): Promise<{ total: number; rewarded: number; waiting: number; referrerCoins: number; friendCoins: number }> {
  if (noVisibleOrgs(visible)) return { total: 0, rewarded: 0, waiting: 0, referrerCoins: 0, friendCoins: 0 };
  const [row] = await db.all<{ total: number; rewarded: number; waiting: number; referrerCoins: number; friendCoins: number }>(sql`
    select count(*) as total,
      count(*) filter (where r.status = 'rewarded') as rewarded,
      count(*) filter (where r.status = 'joined') as waiting,
      coalesce(sum(r.referrer_coins) filter (where r.status <> 'reversed'), 0) as referrerCoins,
      coalesce(sum(r.friend_coins) filter (where r.status <> 'reversed'), 0) as friendCoins
    from referrals r where ${customerVisible(sql`r.referred_user_id`, visible)}`);
  return { total: Number(row!.total), rewarded: Number(row!.rewarded), waiting: Number(row!.waiting), referrerCoins: Number(row!.referrerCoins), friendCoins: Number(row!.friendCoins) };
}

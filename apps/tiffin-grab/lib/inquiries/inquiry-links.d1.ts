import { and, desc, eq, inArray, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { stageFor } from "@/lib/inquiries/status";
import { looksGeneratedName } from "@/lib/inquiries/quick-add";
import { defaultOrgIdD1, inquiryOwnerD1 } from "@/lib/staff/default-owner.d1";

export type PurchaseInputD1 = {
  orderId: string;
  userId: string;
  inquiryId?: string;
  contact: { fullName: string; email: string | null; phone: string | null };
  kind: "plan" | "trial";
  source: "website" | "manual";
};

export type LinkEnv = {
  now: number;
  /** The user every record falls back to when there is no staff at all. */
  systemUserId: () => Promise<string | null>;
  roll?: number;
};

type Row = typeof s.inquiries.$inferSelect;
type Patch = Partial<typeof s.inquiries.$inferInsert>;
const ROUND_EVENTS = ["converted", "renewed"] as const;
const STAGE_RANK: Record<Row["stage"], number> = { follow_up: 5, contacted: 4, quoted: 4, new: 3, converted: 2, lost: 1 };

function contactPredicate(phone: string | null, email: string | null): SQL | null {
  const n = phone?.toLowerCase();
  const parts = [
    ...(n ? [eq(sql`lower(${s.inquiries.phone})`, n), eq(sql`lower(${s.inquiries.whatsappPhone})`, n)] : []),
    ...(email ? [eq(sql`lower(${s.inquiries.email})`, email.toLowerCase())] : []),
  ];
  return parts.length ? or(...parts)! : null;
}

/** The person's row: highest stage first, then an email match (the login identity), then latest activity, then newest. */
async function findMatch(db: Db, phone: string | null, email: string | null): Promise<Row | null> {
  const match = contactPredicate(phone, email);
  if (!match) return null;
  const rows = await db
    .select({ row: s.inquiries, latest: sql<number>`coalesce((select max(${s.inquiryActivities.createdAt}) from ${s.inquiryActivities} where ${s.inquiryActivities.inquiryId} = ${s.inquiries.id}), 0)` })
    .from(s.inquiries)
    .where(match);
  const byEmail = (r: Row) => (email && r.email?.toLowerCase() === email.toLowerCase() ? 1 : 0);
  rows.sort((a, b) => STAGE_RANK[b.row.stage] - STAGE_RANK[a.row.stage] || byEmail(b.row) - byEmail(a.row) || Number(b.latest) - Number(a.latest) || b.row.createdAt - a.row.createdAt);
  return rows[0]?.row ?? null;
}

async function findInquiry(db: Db, p: PurchaseInputD1): Promise<Row | null> {
  if (p.inquiryId) {
    const [byId] = await db.select().from(s.inquiries).where(eq(s.inquiries.id, p.inquiryId)).limit(1);
    if (byId) return byId;
  }
  const [byCustomer] = await db.select().from(s.inquiries).where(eq(s.inquiries.customerId, p.userId)).orderBy(desc(s.inquiries.updatedAt)).limit(1);
  return byCustomer ?? (await findMatch(db, p.contact.phone, p.contact.email));
}

const isEmpty = (v: unknown) => v == null || (typeof v === "string" && !v.trim());

/** Contact details from this purchase that the row lacks. An identifier another row already holds is skipped: it would break that row's unique index. */
async function fillContact(db: Db, row: Row, c: PurchaseInputD1["contact"]): Promise<Patch> {
  const patch: Patch = {};
  if (!isEmpty(c.fullName) && row.leadNumber != null && looksGeneratedName(row.fullName ?? "")) patch.fullName = c.fullName;
  else if (!isEmpty(c.fullName) && isEmpty(row.fullName)) patch.fullName = c.fullName;
  for (const f of ["phone", "email"] as const) {
    const v = c[f];
    if (isEmpty(v) || !isEmpty(row[f])) continue;
    const lower = v!.toLowerCase();
    const held = f === "email"
      ? eq(sql`lower(${s.inquiries.email})`, lower)
      : or(eq(sql`lower(${s.inquiries.phone})`, lower), eq(sql`lower(${s.inquiries.whatsappPhone})`, lower));
    const [other] = await db.select({ id: s.inquiries.id }).from(s.inquiries).where(and(held, ne(s.inquiries.id, row.id))).limit(1);
    if (!other) patch[f] = v!;
  }
  return patch;
}

const activity = (db: Db, a: Omit<typeof s.inquiryActivities.$inferInsert, "createdAt" | "updatedAt">, now: number) =>
  db.insert(s.inquiryActivities).values({ ...a, createdAt: now } as never);

async function createForBuyer(db: Db, p: PurchaseInputD1, env: LinkEnv): Promise<Row> {
  const [src] = await db.select({ id: s.leadSources.id }).from(s.leadSources).where(eq(s.leadSources.key, p.source)).limit(1);
  if (!src) throw new Error(`Unknown lead source: ${p.source}`);
  const owner = (await inquiryOwnerD1(db, src.id, p.source, null, env.roll)) ?? (await env.systemUserId());
  const [inq] = await db.insert(s.inquiries).values({
    fullName: p.contact.fullName,
    phone: p.contact.phone,
    email: p.contact.email,
    sourceId: src.id,
    currentOwner: owner,
    stage: stageFor(null),
    organizationId: await defaultOrgIdD1(db),
    createdAt: env.now,
    updatedAt: env.now,
  } as never).returning();
  await activity(db, { inquiryId: inq!.id, type: "created", toStage: inq!.stage, orderId: null, details: { origin: "purchase", source: p.source } }, env.now);
  return inq!;
}

/**
 * The one place an order links to its inquiry. A first sale converts the row; any later order is a renewal round:
 * the pointer moves and the renewal status resets, but the lead status stays converted. Safe to call twice for one order.
 * Returns null when the matched row belongs to another customer.
 */
export async function recordPurchaseD1(db: Db, p: PurchaseInputD1, env: LinkEnv): Promise<{ inquiryId: string; round: "first" | "renewal" } | null> {
  const { now } = env;
  const inq = (await findInquiry(db, p)) ?? (await createForBuyer(db, p, env));
  if (inq.customerId != null && inq.customerId !== p.userId) {
    await activity(db, { inquiryId: inq.id, type: "match_conflict", orderId: p.orderId, note: "An order by a different customer matched this inquiry's contact.", details: { otherCustomer: true } }, now);
    return null;
  }
  const [done] = await db.select({ type: s.inquiryActivities.type }).from(s.inquiryActivities)
    .where(and(eq(s.inquiryActivities.inquiryId, inq.id), eq(s.inquiryActivities.orderId, p.orderId), inArray(s.inquiryActivities.type, [...ROUND_EVENTS]))).limit(1);
  if (done) return { inquiryId: inq.id, round: done.type === "converted" ? "first" : "renewal" };

  // The first sale is the customer's earliest order that was not cancelled, so an abandoned checkout
  // replaced by a real one does not turn the sale into a renewal.
  const [me] = await db.select({ createdAt: s.orders.createdAt }).from(s.orders).where(eq(s.orders.id, p.orderId)).limit(1);
  const [earlier] = await db.select({ id: s.orders.id }).from(s.orders)
    .where(and(eq(s.orders.userId, p.userId), ne(s.orders.id, p.orderId), ne(s.orders.status, "cancelled"), lt(s.orders.createdAt, me?.createdAt ?? now))).limit(1);
  const isFirst = !earlier;

  // An order older than the one the row already points at (a missed link the reconcile found) is history only.
  if (inq.currentOrderId != null && inq.currentOrderId !== p.orderId) {
    const [cur] = await db.select({ createdAt: s.orders.createdAt, status: s.orders.status }).from(s.orders).where(eq(s.orders.id, inq.currentOrderId)).limit(1);
    if (cur && cur.status !== "cancelled" && me && me.createdAt < cur.createdAt) {
      await activity(db, { inquiryId: inq.id, type: isFirst ? "converted" : "renewed", orderId: p.orderId }, now);
      return { inquiryId: inq.id, round: isFirst ? "first" : "renewal" };
    }
  }

  const sold = p.kind === "trial" ? "took_trial" : "took_plan";
  if (isFirst) {
    const patch = await fillContact(db, inq, p.contact);
    await db.batch([
      db.update(s.inquiries).set({ ...patch, customerId: p.userId, currentOrderId: p.orderId, subStatus: sold, stage: stageFor(sold), nextFollowUpAt: null, updatedAt: now } as never).where(eq(s.inquiries.id, inq.id)),
      activity(db, { inquiryId: inq.id, type: "converted", orderId: p.orderId, fromStage: inq.stage, toStage: stageFor(sold), fromSubStatus: inq.subStatus, toSubStatus: sold }, now),
    ] as never);
    return { inquiryId: inq.id, round: "first" };
  }

  // A row that never saw this customer's first sale is still a lead: buying closes it.
  const closesLead = inq.stage !== "converted" ? { subStatus: sold, stage: "converted" as const, nextFollowUpAt: null } : {};
  await db.batch([
    db.update(s.inquiries).set({
      ...closesLead,
      customerId: p.userId,
      currentOrderId: p.orderId,
      renewalStatus: null,
      renewalStatusSetAt: null,
      renewalStatusSource: null,
      renewalFollowUpAt: null,
      renewalLostReason: null,
      updatedAt: now,
    } as never).where(eq(s.inquiries.id, inq.id)),
    activity(db, { inquiryId: inq.id, type: "renewed", orderId: p.orderId }, now),
  ] as never);
  return { inquiryId: inq.id, round: "renewal" };
}

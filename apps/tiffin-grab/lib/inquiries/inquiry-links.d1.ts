import { makePublicId } from "@foundry/database";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { ConflictError } from "@/lib/errors";
import { roundLabel } from "@/lib/inquiries/display";
import { looksGeneratedName } from "@/lib/inquiries/quick-add";
import { stageFor } from "@/lib/inquiries/status";
import { commit, guard, type Stmt } from "@/lib/menu/batch.d1";
import { laterOrderD1 } from "@/lib/orders/queries.d1";
import { defaultOrgIdD1, inquiryOwnerD1 } from "@/lib/staff/default-owner.d1";
import { noVisibleOrgs, sees, type Visible } from "@/lib/tenant/org-scope.d1";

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

const newActivityId = makePublicId("iac");
const changed = () => new ConflictError("This inquiry just changed. Reload it and try again.");
const defaultEnv = (): LinkEnv => ({ now: Date.now(), systemUserId: async () => null });

/** Customer created without an order: link only, never overwrite another customer. */
export async function linkCustomer(
  db: Db,
  inquiryId: string,
  userId: string,
  env: Pick<LinkEnv, "now"> = { now: Date.now() },
): Promise<void> {
  await db
    .update(s.inquiries)
    .set({ customerId: userId, updatedAt: env.now } as never)
    .where(and(eq(s.inquiries.id, inquiryId), isNull(s.inquiries.customerId)));
}

/**
 * Daily repair: link orders recordPurchaseD1 missed (it never fails an order, so a failure leaves a gap),
 * and move the pointer off a cancelled current order.
 */
export async function reconcileOrders(
  db: Db,
  sinceMs: number,
  env: LinkEnv = defaultEnv(),
): Promise<{ linked: number; repointed: number }> {
  const unlinked = await db
    .select({
      orderId: s.orders.id,
      userId: s.orders.userId,
      trialLength: s.orders.trialLength,
      name: s.users.name,
      email: s.users.email,
      phone: s.users.phone,
      fullName: s.orders.fullName,
    })
    .from(s.orders)
    .innerJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(
      and(
        gte(s.orders.createdAt, sinceMs),
        ne(s.orders.status, "cancelled"),
        notExists(
          db
            .select({ x: sql`1` })
            .from(s.inquiryActivities)
            .where(and(eq(s.inquiryActivities.orderId, s.orders.id), inArray(s.inquiryActivities.type, [...ROUND_EVENTS]))),
        ),
      ),
    )
    .orderBy(asc(s.orders.createdAt), asc(s.orders.id));

  let linked = 0;
  for (const o of unlinked) {
    if (!o.userId) continue;
    const r = await recordPurchaseD1(
      db,
      {
        orderId: o.orderId,
        userId: o.userId,
        contact: { fullName: o.name?.trim() ? o.name : o.fullName, email: o.email, phone: o.phone },
        kind: o.trialLength != null ? "trial" : "plan",
        source: "website",
      },
      env,
    );
    if (r) linked++;
  }

  const stale = await db
    .select({ inq: s.inquiries })
    .from(s.inquiries)
    .innerJoin(s.orders, eq(s.orders.id, s.inquiries.currentOrderId))
    .where(and(eq(s.orders.status, "cancelled"), isNotNull(s.inquiries.customerId)));

  let repointed = 0;
  for (const { inq } of stale) {
    const [prev] = await db
      .select({ id: s.orders.id })
      .from(s.orders)
      .where(and(eq(s.orders.userId, inq.customerId!), ne(s.orders.status, "cancelled")))
      .orderBy(desc(s.orders.createdAt), desc(s.orders.id))
      .limit(1);
    const tookSale = inq.subStatus === "took_plan" || inq.subStatus === "took_trial";
    const guardStale = guard(
      prev
        ? "EXISTS (SELECT 1 FROM inquiries i JOIN orders o ON o.id = ? WHERE i.id = ? AND i.current_order_id = ? AND i.updated_at = ? AND o.status <> 'cancelled')"
        : "EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND current_order_id = ? AND updated_at = ?)",
      prev ? [prev.id, inq.id, inq.currentOrderId, inq.updatedAt] : [inq.id, inq.currentOrderId, inq.updatedAt],
    );
    const nextUpdatedAt = Math.max(env.now, inq.updatedAt + 1);
    const patch: Patch = prev
      ? { currentOrderId: prev.id, updatedAt: nextUpdatedAt }
      : { currentOrderId: null, ...(tookSale ? { subStatus: null, stage: stageFor(null) } : {}), updatedAt: nextUpdatedAt };
    try {
      await commit(db, [guardStale, db.update(s.inquiries).set(patch as never).where(eq(s.inquiries.id, inq.id))], changed);
      repointed++;
    } catch (e) {
      if (e instanceof ConflictError) continue;
      // Reopening can hit a unique index (a pre-merge duplicate); just drop the pointer.
      await commit(
        db,
        [guardStale, db.update(s.inquiries).set({ currentOrderId: prev?.id ?? null, updatedAt: nextUpdatedAt } as never).where(eq(s.inquiries.id, inq.id))],
        changed,
      );
      repointed++;
    }
  }
  return { linked, repointed };
}

async function orderBuyer(db: Db, orderId: string) {
  const [o] = await db
    .select({
      id: s.orders.id,
      userId: s.orders.userId,
      trialLength: s.orders.trialLength,
      fullName: s.orders.fullName,
      organizationId: s.orders.organizationId,
      name: s.users.name,
      email: s.users.email,
      phone: s.users.phone,
    })
    .from(s.orders)
    .leftJoin(s.users, eq(s.users.id, s.orders.userId))
    .where(eq(s.orders.id, orderId))
    .limit(1);
  return o;
}

/** The inquiry that tracks an order: the one pointing at it, else the customer's, else a contact match. Never creates. */
export async function inquiryForOrder(db: Db, orderId: string): Promise<Row | null> {
  const [byPointer] = await db
    .select()
    .from(s.inquiries)
    .where(eq(s.inquiries.currentOrderId, orderId))
    .orderBy(asc(s.inquiries.createdAt), sql`${s.inquiries}.rowid asc`)
    .limit(1);
  if (byPointer) return byPointer;
  const o = await orderBuyer(db, orderId);
  if (!o?.userId) return null;
  const [byCustomer] = await db
    .select()
    .from(s.inquiries)
    .where(eq(s.inquiries.customerId, o.userId))
    .orderBy(desc(s.inquiries.updatedAt), desc(s.inquiries.createdAt))
    .limit(1);
  if (byCustomer) return byCustomer;
  const match = await findMatch(db, o.phone, o.email);
  // A shared phone or email must not hand one customer's order to another customer's inquiry.
  return match && (match.customerId == null || match.customerId === o.userId) ? match : null;
}

/** Daily, as an order nears its end: open its renewal round once (auto `expected`). Skips once a later plan exists. */
export async function openRenewal(db: Db, orderId: string, env: LinkEnv = defaultEnv()): Promise<"opened" | "skipped"> {
  const [later] = await db.all<{ later: number }>(sql`select ${laterOrderD1("o")} as later from orders o where o.id = ${orderId} limit 1`);
  if (!later || Boolean(later.later)) return "skipped";
  let inq = await inquiryForOrder(db, orderId);
  if (!inq) {
    const o = await orderBuyer(db, orderId);
    if (!o?.userId) return "skipped";
    await recordPurchaseD1(
      db,
      {
        orderId,
        userId: o.userId,
        contact: { fullName: o.name?.trim() ? o.name : o.fullName, email: o.email, phone: o.phone },
        kind: o.trialLength != null ? "trial" : "plan",
        source: "website",
      },
      env,
    );
    inq = await inquiryForOrder(db, orderId);
    if (!inq) return "skipped";
  }
  const [started] = await db
    .select({ id: s.inquiryActivities.id })
    .from(s.inquiryActivities)
    .where(and(eq(s.inquiryActivities.inquiryId, inq.id), eq(s.inquiryActivities.orderId, orderId), eq(s.inquiryActivities.type, "renewal_started")))
    .limit(1);
  if (started) return "skipped";

  const [ord] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  const organizationId = ord?.organizationId ?? inq.organizationId;
  try {
    await commit(
      db,
      [
        guard(
          "EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND updated_at = ?) AND NOT EXISTS (SELECT 1 FROM inquiry_activities WHERE inquiry_id = ? AND order_id = ? AND type = 'renewal_started')",
          [inq.id, inq.updatedAt, inq.id, orderId],
        ),
        db
          .update(s.inquiries)
          .set({
            currentOrderId: orderId,
            renewalStatus: "expected",
            renewalStatusSource: "auto",
            renewalStatusSetAt: env.now,
            updatedAt: Math.max(env.now, inq.updatedAt + 1),
          } as never)
          .where(eq(s.inquiries.id, inq.id)),
        activity(
          db,
          {
            inquiryId: inq.id,
            organizationId,
            type: "renewal_started",
            orderId,
            details: { renewalStatusTo: "expected" },
          },
          env.now,
        ),
      ],
      changed,
    );
  } catch (e) {
    if (e instanceof ConflictError) {
      const [already] = await db
        .select({ id: s.inquiryActivities.id })
        .from(s.inquiryActivities)
        .where(and(eq(s.inquiryActivities.inquiryId, inq.id), eq(s.inquiryActivities.orderId, orderId), eq(s.inquiryActivities.type, "renewal_started")))
        .limit(1);
      if (already) return "skipped";
    }
    throw e;
  }
  return "opened";
}

/** One reminder_sent activity per reminder key (the outbox dedupe key), so a cron rerun adds nothing. */
export async function logReminderSent(
  db: Db,
  orderId: string,
  reminderKey?: string,
  env: { now?: number; actorId?: string | null } = {},
): Promise<void> {
  const inq = await inquiryForOrder(db, orderId);
  if (!inq) return;
  if (reminderKey) {
    const [dup] = await db
      .select({ id: s.inquiryActivities.id })
      .from(s.inquiryActivities)
      .where(
        and(
          eq(s.inquiryActivities.inquiryId, inq.id),
          eq(s.inquiryActivities.type, "reminder_sent"),
          sql`json_extract(${s.inquiryActivities.details}, '$.reminderKey') = ${reminderKey}`,
        ),
      )
      .limit(1);
    if (dup) return;
  }
  const now = env.now ?? Date.now();
  const actorId = env.actorId ?? null;
  const [ord] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  const organizationId = ord?.organizationId ?? inq.organizationId;
  if (reminderKey) {
    const insertUnique: Stmt = {
      sql: `INSERT INTO inquiry_activities (id, inquiry_id, order_id, organization_id, type, details, created_at, created_by)
            SELECT ?, ?, ?, ?, 'reminder_sent', ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM inquiries WHERE id = ?)
              AND NOT EXISTS (
                SELECT 1 FROM inquiry_activities
                WHERE inquiry_id = ? AND type = 'reminder_sent' AND json_extract(details, '$.reminderKey') = ?
              )`,
      params: [newActivityId(), inq.id, orderId, organizationId, JSON.stringify({ reminderKey }), now, actorId, inq.id, inq.id, reminderKey],
    };
    await commit(db, [insertUnique], changed);
    return;
  }
  await commit(
    db,
    [
      guard("EXISTS (SELECT 1 FROM inquiries WHERE id = ?)", [inq.id]),
      activity(db, { inquiryId: inq.id, orderId, organizationId, type: "reminder_sent", details: null, createdBy: actorId }, now),
    ],
    changed,
  );
}

export type RenewalMirror = {
  type: "note" | "call" | "whatsapp" | "email" | "callback" | "status_change" | "reminder_sent";
  note?: string | null;
  outcome?: string | null;
  nextFollowUpAt?: number | null;
  status?: { from: RenewalTrackStatus | null; to: RenewalTrackStatus | null; lostReason: LostReasonValue | null };
};
type RenewalTrackStatus = NonNullable<Row["renewalStatus"]>;
type LostReasonValue = NonNullable<Row["renewalLostReason"]>;

/**
 * A Renewals-desk write lands on the person's inquiry. The renewal columns change only for the inquiry's
 * current order; any order gets the activity on its round.
 */
export async function mirrorRenewalActivity(
  db: Db,
  orderId: string,
  m: RenewalMirror,
  env: { now?: number; actorId?: string | null } = {},
): Promise<void> {
  const inq = await inquiryForOrder(db, orderId);
  if (!inq) return;
  const now = env.now ?? Date.now();
  const actorId = env.actorId ?? null;
  const [ord] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  const organizationId = ord?.organizationId ?? inq.organizationId;

  const stmts: Stmt[] = [guard("EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND updated_at = ?)", [inq.id, inq.updatedAt])];
  if (inq.currentOrderId === orderId) {
    const patch: Patch = {};
    if (m.status) {
      Object.assign(patch, {
        renewalStatus: m.status.to,
        renewalStatusSource: "staff",
        renewalStatusSetAt: now,
        renewalLostReason: m.status.lostReason,
      });
    }
    if (m.nextFollowUpAt !== undefined) patch.renewalFollowUpAt = m.nextFollowUpAt;
    if (Object.keys(patch).length) {
      stmts.push(
        db
          .update(s.inquiries)
          .set({ ...patch, updatedAt: Math.max(now, inq.updatedAt + 1), updatedBy: actorId } as never)
          .where(eq(s.inquiries.id, inq.id)),
      );
    }
  }
  stmts.push(
    activity(
      db,
      {
        inquiryId: inq.id,
        orderId,
        organizationId,
        type: m.type === "status_change" ? "stage_change" : m.type,
        note: m.note ?? null,
        outcome: m.outcome ?? null,
        nextFollowUpAt: m.nextFollowUpAt ?? null,
        lostReason: m.status?.lostReason ?? null,
        details: m.status ? { renewalStatusFrom: m.status.from, renewalStatusTo: m.status.to } : null,
        createdBy: actorId,
      },
      now,
    ),
  );
  await commit(db, stmts, changed);
}

export type InquiryOrderCard = {
  publicId: string;
  fullName: string | null;
  ownerName: string | null;
  stage: Row["stage"];
  renewalStatus: Row["renewalStatus"];
  nextFollowUpAt: number | null;
  roundLabel: string;
};

/** The order page's inquiry summary. An inquiry outside the caller's visible orgs reads as none. */
export async function inquiryOrderCard(db: Db, orderId: string, visible: Visible): Promise<InquiryOrderCard | null> {
  if (noVisibleOrgs(visible)) return null;
  let [inq] = await db
    .select()
    .from(s.inquiries)
    .where(eq(s.inquiries.currentOrderId, orderId))
    .orderBy(asc(s.inquiries.createdAt), sql`${s.inquiries}.rowid asc`)
    .limit(1);
  if (!inq) {
    const [viaActivity] = await db
      .select({ inq: s.inquiries })
      .from(s.inquiryActivities)
      .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
      .where(eq(s.inquiryActivities.orderId, orderId))
      .orderBy(asc(s.inquiryActivities.createdAt), sql`${s.inquiryActivities}.rowid asc`)
      .limit(1);
    inq = viaActivity?.inq;
  }
  if (!inq) return null;
  if (visible !== "all" && (inq.organizationId == null || !sees(visible, inq.organizationId))) return null;
  const [owner] = inq.currentOwner != null
    ? await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, inq.currentOwner)).limit(1)
    : [];
  const [rank] = await db.all<{ n: number }>(
    sql`select (select count(*) from orders o2 where o2.user_id = o.user_id and o2.created_at <= o.created_at) as n from orders o where o.id = ${orderId} limit 1`,
  );
  return {
    publicId: inq.id,
    fullName: inq.fullName,
    ownerName: owner?.name ?? null,
    stage: inq.stage,
    renewalStatus: inq.renewalStatus,
    nextFollowUpAt: inq.renewalFollowUpAt ?? inq.nextFollowUpAt,
    roundLabel: roundLabel(rank?.n == null ? null : Number(rank.n)),
  };
}

/** The order's inquiry, creating and linking one for its buyer when none exists, so a desk write is never dropped. */
export async function ensureInquiryForOrder(db: Db, orderId: string, env: LinkEnv = defaultEnv()): Promise<Row | null> {
  const found = await inquiryForOrder(db, orderId);
  if (found) return found;
  const o = await orderBuyer(db, orderId);
  if (!o?.userId) return null;
  await recordPurchaseD1(
    db,
    {
      orderId,
      userId: o.userId,
      contact: { fullName: o.name?.trim() ? o.name : o.fullName, email: o.email, phone: o.phone },
      kind: o.trialLength != null ? "trial" : "plan",
      source: "website",
    },
    env,
  );
  return inquiryForOrder(db, orderId);
}

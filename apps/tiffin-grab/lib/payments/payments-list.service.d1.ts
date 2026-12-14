import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PaymentProof } from "@/db/d1/schema/orders";
import { currentMonthEpochRange } from "@/lib/dates/epoch-window";
import { dateQs, parseRangeParams, rangeParams, type WithUrlDates } from "@/lib/dates/range-params";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import type { SendState } from "@/lib/notifications/send-state";
import {
  PAYMENT_METHOD_OPTIONS,
  PAYMENT_SORT_KEYS,
  PAYMENT_STATUS_OPTIONS,
  STRIPE_FACETS,
  type PaymentRow,
  type PaymentSortKey,
} from "@/lib/payments/facets";
import { NOTE_AMOUNT_MISMATCH, NOTE_CANCELLED_ORDER, NOTE_CC_NO_SURCHARGE, NOTE_DUPLICATE_CHARGE, NOTE_PI_OTHER_PAYMENT } from "@/lib/payments/stripe-notes";
import type { DeliveryState } from "@/lib/relay/delivery-state";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope";
import { customerVisible } from "@/lib/tenant/customer-scope.d1";
import { round2 } from "@foundry/commons/util/money";
import { DAY_MS } from "@foundry/commons/util/dates";
import { pageOrder } from "@foundry/database";
import { pageOffset, parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { and, eq, gte, inArray, isNull, lte, or, sql, type AnyColumn, type SQL } from "drizzle-orm";

const moneyDate = sql`coalesce(${s.payments.capturedAt}, ${s.payments.createdAt})`;

const SORT_COL = {
  time: s.payments.createdAt,
  customer: s.users.email,
  order: s.orders.id,
  method: s.payments.method,
  status: s.payments.status,
  amount: s.payments.amount,
} as const;

type Dated = { from?: string; to?: string; range?: string };
type Sp = Dated & { q?: string; sort?: string; dir?: string; status?: string; method?: string; attention?: string; owner?: string; basis?: string; page?: string; size?: string };

const FLAGGED_NOTES = [
  `${NOTE_AMOUNT_MISMATCH} %`,
  `${NOTE_PI_OTHER_PAYMENT} % belongs to another payment%`,
  `${NOTE_CANCELLED_ORDER} %`,
  `${NOTE_CC_NO_SURCHARGE} %`,
  `${NOTE_DUPLICATE_CHARGE} %`,
];

const activityExists = (cond: SQL) =>
  sql`exists (select 1 from order_activities oa where oa.order_id = ${s.payments.orderId} and ${cond})`;

function attentionWhere(values: string[], now: number): SQL | undefined {
  const conds = values.map((v): SQL => {
    switch (v) {
      case "stuck":
        return sql`(${s.payments.status} = 'awaiting_payment' and ${s.payments.providerRef} is not null and ${s.payments.createdAt} < ${now - 120_000})`;
      case "failed":
        return activityExists(sql`oa.type = 'payment_failed' and oa.created_at > ${now - 7 * DAY_MS}`);
      case "flagged":
        return activityExists(sql`oa.type = 'payment_failed' and (${sql.join(FLAGGED_NOTES.map((n) => sql`oa.note like ${n}`), sql` or `)})`);
      case "disputed":
        return activityExists(sql`oa.type = 'payment_disputed'`);
      case "event_error":
        return sql`exists (select 1 from stripe_events se where se.payment_id = ${s.payments.id} and se.error is not null)`;
      default:
        return sql`${s.payments.taxSource} = 'fallback'`;
    }
  });
  return conds.length ? or(...conds) : undefined;
}

const csv = (v: string | undefined, allowed: readonly { value: string }[]) =>
  (v ?? "")
    .split(",")
    .filter((x) => allowed.some((a) => a.value === x));

function fillDefaultMonth<T extends Dated>(sp: T, timezone: string, now: number): T {
  const parsed = parseRangeParams(sp, timezone, now);
  if (parsed.from == null && parsed.to == null) {
    const month = currentMonthEpochRange(timezone, now);
    return { ...sp, from: String(month.from), to: String(month.to), dateQs: "" } satisfies WithUrlDates as T;
  }
  const dates = parsed.preset ? rangeParams({ preset: parsed.preset }, timezone, now) : rangeParams(parsed, timezone, now, { exact: true });
  return {
    ...sp,
    from: parsed.from == null ? undefined : String(parsed.from),
    to: parsed.to == null ? undefined : String(parsed.to),
    dateQs: dateQs(dates),
  } satisfies WithUrlDates as T;
}

function bounds(sp: Dated, ge: (v: number) => SQL, le: (v: number) => SQL): SQL | undefined {
  const n = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const a = n(sp.from);
  const b = n(sp.to);
  if (a != null && b != null) return and(ge(Math.min(a, b)), le(Math.max(a, b)));
  if (a != null) return ge(a);
  if (b != null) return le(b);
  return undefined;
}

const epochBoundsWhere = (col: AnyColumn, sp: Dated) => bounds(sp, (v) => gte(col, v), (v) => lte(col, v));
const epochBoundsWhereSql = (expr: SQL, sp: Dated) => bounds(sp, (v) => gte(expr, v), (v) => lte(expr, v));

function epochRange(sp: Dated, now: number): { from: number; to: number } {
  const n = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const a = n(sp.from) ?? 0;
  const b = n(sp.to) ?? now;
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** Handles >90 org ids without hitting D1's 100-bind limit. */
function scopeOrgs(col: AnyColumn, visible: Visible): SQL | undefined {
  if (visible === "all") return undefined;
  if (visible.length === 0) return sql`1 = 0`;
  if (visible.length > 90) return sql`${col} in (select value from json_each(${JSON.stringify(visible)}))`;
  return orgScope(col, visible);
}

const dollars = (cents: unknown): number => round2(Number(cents ?? 0) / 100);

const engineStatus = (status: string) => (status === "skipped" ? "sent" : status);

function relaySendState(last: (Partial<SendState> & { status: string; at: number; key?: string }) | null, state: Map<string, DeliveryState>): SendState | null {
  if (!last) return null;
  const { key, ...base } = last;
  const hit = key ? state.get(key) : undefined;
  if (!hit) return { status: engineStatus(base.status), at: base.at, deliveredAt: base.deliveredAt ?? null, openedAt: base.openedAt ?? null };
  return { status: engineStatus(hit.status), at: base.at, deliveredAt: hit.deliveredAt, openedAt: hit.opens > 0 ? hit.sentAt : null };
}

export const OVERDUE_DAYS = 3;

export type PaymentKpis = {
  range: { from: number; to: number };
  collected: number;
  collectedCount: number;
  ordersPaid: number;
  previousCollected: number;
  toVerify: { count: number; oldestAt: number | null };
  awaiting: { count: number; amount: number };
  overdue: { count: number; amount: number };
  rejectedCount: number;
  /** Awaiting payment on a link that has passed its expiry (void links are rejected, so not counted). */
  expired: { count: number; amount: number };
};

export type ListPaymentsEffects = {
  deliveryState?: (keys: string[]) => Promise<Map<string, DeliveryState>>;
  proofView?: (proof: PaymentProof | null, folders: string[]) => Promise<{ thumbUrl: string | null; href: string } | null>;
};

export async function getPaymentKpis(
  db: Db,
  visible: Visible,
  sp: Dated,
  opts: { timezone?: string; now?: number; method?: "etransfer" | "stripe" } = {},
): Promise<PaymentKpis> {
  const now = opts.now ?? Date.now();
  const timezone = opts.timezone ?? APP_DEFAULTS.timezone;
  const { from, to } = epochRange(fillDefaultMonth(sp, timezone, now), now);
  if (noVisibleOrgs(visible)) {
    return {
      range: { from, to },
      collected: 0,
      collectedCount: 0,
      ordersPaid: 0,
      previousCollected: 0,
      toVerify: { count: 0, oldestAt: null },
      awaiting: { count: 0, amount: 0 },
      overdue: { count: 0, amount: 0 },
      rejectedCount: 0,
      expired: { count: 0, amount: 0 },
    };
  }
  const prevTo = from - 1;
  const prevFrom = prevTo - (to - from);
  const overdueBefore = now - OVERDUE_DAYS * DAY_MS;
  const inRange = (a: number, b: number) => sql`${s.payments.createdAt} between ${a} and ${b}`;
  const cur = inRange(from, to);
  const prev = inRange(prevFrom, prevTo);
  const expired = sql`${s.payments.status} = 'awaiting_payment' and ${s.payments.expiresAt} > 0 and ${s.payments.expiresAt} <= ${now} and ${cur}`;

  const [r] = await db
    .select({
      collected: sql<number>`coalesce(sum(case when ${s.payments.status} = 'paid' and ${cur} then ${s.payments.amount} else 0 end), 0)`,
      collectedCount: sql<number>`cast(coalesce(sum(case when ${s.payments.status} = 'paid' and ${cur} then 1 else 0 end), 0) as integer)`,
      ordersPaid: sql<number>`count(distinct case when ${s.payments.status} = 'paid' and ${cur} then ${s.payments.orderId} end)`,
      previousCollected: sql<number>`coalesce(sum(case when ${s.payments.status} = 'paid' and ${prev} then ${s.payments.amount} else 0 end), 0)`,
      verifyCount: sql<number>`cast(coalesce(sum(case when ${s.payments.status} = 'pending_verification' and ${cur} then 1 else 0 end), 0) as integer)`,
      verifyOldestAt: sql<number | null>`min(case when ${s.payments.status} = 'pending_verification' and ${cur} then coalesce(${s.payments.claimedAt}, ${s.payments.createdAt}) end)`,
      awaitingCount: sql<number>`cast(coalesce(sum(case when ${s.payments.status} = 'awaiting_payment' and ${cur} then 1 else 0 end), 0) as integer)`,
      awaitingAmount: sql<number>`coalesce(sum(case when ${s.payments.status} = 'awaiting_payment' and ${cur} then ${s.payments.amount} else 0 end), 0)`,
      overdueCount: sql<number>`cast(coalesce(sum(case when ${s.payments.status} = 'awaiting_payment' and ${s.payments.createdAt} < ${overdueBefore} and ${cur} then 1 else 0 end), 0) as integer)`,
      overdueAmount: sql<number>`coalesce(sum(case when ${s.payments.status} = 'awaiting_payment' and ${s.payments.createdAt} < ${overdueBefore} and ${cur} then ${s.payments.amount} else 0 end), 0)`,
      rejectedCount: sql<number>`cast(coalesce(sum(case when ${s.payments.status} = 'rejected' and ${cur} then 1 else 0 end), 0) as integer)`,
      expiredCount: sql<number>`cast(coalesce(sum(case when ${expired} then 1 else 0 end), 0) as integer)`,
      expiredAmount: sql<number>`coalesce(sum(case when ${expired} then ${s.payments.amount} else 0 end), 0)`,
    })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(opts.method ? eq(s.payments.method, opts.method) : undefined, scopeOrgs(s.orders.organizationId, visible)));

  return {
    range: { from, to },
    collected: dollars(r!.collected),
    collectedCount: r!.collectedCount,
    ordersPaid: r!.ordersPaid,
    previousCollected: dollars(r!.previousCollected),
    toVerify: { count: r!.verifyCount, oldestAt: r!.verifyOldestAt == null ? null : Number(r!.verifyOldestAt) },
    awaiting: { count: r!.awaitingCount, amount: dollars(r!.awaitingAmount) },
    overdue: { count: r!.overdueCount, amount: dollars(r!.overdueAmount) },
    rejectedCount: r!.rejectedCount,
    expired: { count: r!.expiredCount, amount: dollars(r!.expiredAmount) },
  };
}

export async function countStripeAttention(
  db: Db,
  visible: Visible,
  sp: Dated,
  opts: { timezone?: string; now?: number } = {},
): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const now = opts.now ?? Date.now();
  const dated = fillDefaultMonth(sp, opts.timezone ?? APP_DEFAULTS.timezone, now);
  const [row] = await db
    .select({ count: sql<number>`cast(count(*) as integer)` })
    .from(s.payments)
    .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
    .where(and(
      eq(s.payments.method, "stripe"),
      epochBoundsWhere(s.payments.createdAt, dated),
      attentionWhere(["stuck", "failed", "flagged", "disputed", "event_error"], now),
      scopeOrgs(s.orders.organizationId, visible),
    ));
  return row!.count;
}

export async function getLedgerKpis(
  db: Db,
  visible: Visible,
  sp: Dated,
  opts: { timezone?: string; now?: number } = {},
) {
  if (noVisibleOrgs(visible)) {
    return {
      payment: { amount: 0, count: 0 },
      refund: { amount: 0, count: 0 },
      discount: { amount: 0, count: 0 },
      adjustment: { amount: 0, count: 0 },
      net: 0,
    };
  }
  const now = opts.now ?? Date.now();
  const dated = fillDefaultMonth(sp, opts.timezone ?? APP_DEFAULTS.timezone, now);
  // Order-bound ledger rows follow the order's org; orderless rows follow their own org or customer visibility.
  const ledgerScope = visible === "all"
    ? undefined
    : or(
        scopeOrgs(s.orders.organizationId, visible),
        and(isNull(s.ledgerEntries.orderId), or(scopeOrgs(s.ledgerEntries.organizationId, visible), customerVisible(sql`${s.ledgerEntries.userId}`, visible))),
      );

  const rows = await db
    .select({
      type: s.ledgerEntries.type,
      direction: s.ledgerEntries.direction,
      amount: sql<number>`coalesce(sum(${s.ledgerEntries.amount}), 0)`,
      count: sql<number>`cast(count(*) as integer)`,
    })
    .from(s.ledgerEntries)
    .leftJoin(s.orders, eq(s.orders.id, s.ledgerEntries.orderId))
    .where(and(epochBoundsWhere(s.ledgerEntries.createdAt, dated), ledgerScope))
    .groupBy(s.ledgerEntries.type, s.ledgerEntries.direction);

  const total = (type: string) => {
    const hit = rows.filter((r) => r.type === type);
    return { amount: dollars(hit.reduce((a, r) => a + Number(r.amount), 0)), count: hit.reduce((a, r) => a + r.count, 0) };
  };
  const signedCents = (dir: string) => rows.filter((r) => r.direction === dir).reduce((a, r) => a + Number(r.amount), 0);
  return {
    payment: total("payment"),
    refund: total("refund"),
    discount: total("discount"),
    adjustment: total("adjustment"),
    net: dollars(signedCents("credit") - signedCents("debit")),
  };
}

export async function getLogKpis(
  db: Db,
  visible: Visible,
  sp: Dated,
  opts: { timezone?: string; now?: number } = {},
) {
  if (noVisibleOrgs(visible)) {
    return { claimed: 0, verified: 0, rejected: 0, failed: 0, events: 0, webhooks: 0, webhookErrors: 0 };
  }
  const now = opts.now ?? Date.now();
  const dated = fillDefaultMonth(sp, opts.timezone ?? APP_DEFAULTS.timezone, now);
  const actType = (t: string) => sql<number>`cast(coalesce(sum(case when ${s.orderActivities.type} = ${t} then 1 else 0 end), 0) as integer)`;

  const eventsQuery = visible === "all"
    ? db
        .select({
          events: sql<number>`cast(count(*) as integer)`,
          errors: sql<number>`cast(coalesce(sum(case when ${s.stripeEvents.error} is not null then 1 else 0 end), 0) as integer)`,
        })
        .from(s.stripeEvents)
        .where(epochBoundsWhere(s.stripeEvents.receivedAt, dated))
    : db
        .select({
          events: sql<number>`cast(count(*) as integer)`,
          errors: sql<number>`cast(coalesce(sum(case when ${s.stripeEvents.error} is not null then 1 else 0 end), 0) as integer)`,
        })
        .from(s.stripeEvents)
        .innerJoin(s.payments, eq(s.payments.id, s.stripeEvents.paymentId))
        .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
        .where(and(epochBoundsWhere(s.stripeEvents.receivedAt, dated), scopeOrgs(s.orders.organizationId, visible)));

  const [[a], [e]] = await Promise.all([
    db
      .select({
        claimed: actType("payment_claimed"),
        verified: actType("payment_verified"),
        rejected: actType("payment_rejected"),
        failed: actType("payment_failed"),
      })
      .from(s.orderActivities)
      .innerJoin(s.orders, eq(s.orders.id, s.orderActivities.orderId))
      .where(and(epochBoundsWhere(s.orderActivities.createdAt, dated), scopeOrgs(s.orders.organizationId, visible))),
    eventsQuery,
  ]);

  return { ...a!, events: a!.claimed + a!.verified + a!.rejected + e!.events, webhooks: e!.events, webhookErrors: e!.errors };
}

function ownerWhere(v?: string) {
  if (!v) return undefined;
  if (v === UNASSIGNED_OWNER) return isNull(s.orders.currentOwner);
  return eq(s.orders.currentOwner, v);
}

export async function listPayments(
  db: Db,
  visible: Visible,
  sp: Sp,
  opts: { where?: SQL; allTime?: boolean; unpaged?: boolean; timezone?: string; now?: number } = {},
  fx: ListPaymentsEffects = {},
): Promise<{ rows: PaymentRow[]; total: number; page: number; size: number; sort: SortState<PaymentSortKey> }> {
  const now = opts.now ?? Date.now();
  const timezone = opts.timezone ?? APP_DEFAULTS.timezone;
  const dated = opts.allTime
    ? { ...sp, from: undefined, to: undefined }
    : sp.q?.trim()
      ? { ...sp, from: undefined, to: undefined, dateQs: undefined }
      : fillDefaultMonth(sp, timezone, now);
  const { page } = parseFilterState([], dated);
  const sort = parseSort(dated, PAYMENT_SORT_KEYS, { column: "time", dir: "desc" });
  if (noVisibleOrgs(visible)) return { rows: [], total: 0, page: page.page, size: page.size, sort };

  const q = dated.q?.trim();
  const statuses = csv(dated.status, PAYMENT_STATUS_OPTIONS);
  const methods = csv(dated.method, PAYMENT_METHOD_OPTIONS);
  const attention = csv(dated.attention, STRIPE_FACETS);
  const pattern = q ? `%${q}%` : undefined;

  const where = and(
    opts.where,
    scopeOrgs(s.orders.organizationId, visible),
    statuses.length ? inArray(s.payments.status, statuses as never[]) : undefined,
    methods.length ? inArray(s.payments.method, methods as never[]) : undefined,
    dated.basis === "money" ? epochBoundsWhereSql(moneyDate, dated) : epochBoundsWhere(s.payments.createdAt, dated),
    attentionWhere(attention, now),
    ownerWhere(dated.owner),
    pattern
      ? or(
          sql`lower(${s.orders.id}) like lower(${pattern})`,
          sql`lower(${s.users.email}) like lower(${pattern})`,
          sql`lower(${s.payments.reference}) like lower(${pattern})`,
          sql`lower(${s.payments.method}) like lower(${pattern})`,
        )
      : undefined,
  );

  const col = sort.column === "time" && dated.basis === "money" ? moneyDate : SORT_COL[sort.column];
  const [[{ total }], rows] = await Promise.all([
    db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(s.payments)
      .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
      .leftJoin(s.users, eq(s.users.id, s.orders.userId))
      .where(where),
    db
      .select({
        publicId: s.payments.id,
        createdAt: s.payments.createdAt,
        status: s.payments.status,
        method: s.payments.method,
        amount: s.payments.amount,
        reference: s.payments.reference,
        proof: s.payments.proof,
        claimedAt: s.payments.claimedAt,
        capturedAt: s.payments.capturedAt,
        note: s.payments.note,
        name: s.users.name,
        email: s.users.email,
        phone: s.users.phone,
        customerPublicId: s.users.id,
        orderPublicId: s.orders.id,
        providerRef: s.payments.providerRef,
        providerCheckedAt: s.payments.providerCheckedAt,
        cardBrand: s.payments.cardBrand,
        cardLast4: s.payments.cardLast4,
        surchargeAmount: s.payments.surchargeAmount,
        taxSource: s.payments.taxSource,
        isAddon: sql<number>`${s.payments.addonRequest} is not null`,
        expiresAt: s.payments.expiresAt,
        lastReminder: sql<string | null>`(select json_object('status', o.status, 'at', o.created_at, 'key', o.idempotency_key)
          from relay_outbox o
          where o.event = 'payment_reminder' and o.recipient_email = ${s.users.email}
            and json_extract(o.payload, '$.vars.payment.orderCode') = ${s.orders.deploymentId}
          order by o.created_at desc, o.rowid desc limit 1)`,
      })
      .from(s.payments)
      .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
      .leftJoin(s.users, eq(s.users.id, s.orders.userId))
      .where(where)
      .orderBy(...pageOrder(sort.dir, col, s.payments.id))
      .limit(opts.unpaged ? 10_000 : page.size)
      .offset(opts.unpaged ? 0 : pageOffset(page.page, page.size)),
  ]);

  const parsed = rows.map((r) => ({
    ...r,
    isAddon: Boolean(r.isAddon),
    lastReminder: r.lastReminder ? (JSON.parse(r.lastReminder) as SendState & { key?: string }) : null,
  }));
  const keys = parsed.flatMap((r) => (r.lastReminder?.key ? [r.lastReminder.key] : []));
  const relayState = keys.length && fx.deliveryState ? await fx.deliveryState(keys) : new Map<string, DeliveryState>();
  const withReminder = parsed.map(({ lastReminder, ...r }) => ({ ...r, lastReminder: relaySendState(lastReminder, relayState) }));

  return {
    rows: await Promise.all(
      withReminder.map(async ({ proof, ...r }) => {
        const view = fx.proofView ? await fx.proofView(proof, [`payments/${r.publicId}`, `payments/${r.orderPublicId}`]) : null;
        return { ...r, proofThumb: view?.thumbUrl ?? proof?.thumbUrl ?? null, proofHref: view?.href ?? null, proofName: proof?.name ?? null };
      }),
    ),
    total,
    page: page.page,
    size: page.size,
    sort,
  };
}

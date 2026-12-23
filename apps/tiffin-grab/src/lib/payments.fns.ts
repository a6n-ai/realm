import { createServerFn } from "@tanstack/react-start";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import type { LucideIcon } from "lucide-react";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { after } from "@/lib/web/server";
import { z } from "zod";
import type { LogRow } from "@/app/(dashboard)/dashboard/payments/logs/page";
import { cardsFor, type PaymentsTab } from "@/app/(dashboard)/dashboard/payments/payment-kpis";
import { parseFilterState } from "@/components/ds";
import { db } from "@/db/d1/client";
import { ledgerEntries, orderActivities, orders, payments, stripeEvents, users } from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { requestNow } from "@/lib/dates/request-now";
import { epochBoundsWhere, withListDates } from "@/lib/wire/list-dates.d1";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { LEDGER_SORT_KEYS, LEDGER_TYPE_OPTIONS, LOG_EVENT_OPTIONS, LOG_SORT_KEYS, STRIPE_EVENT_FILTER } from "@/lib/payments/facets";
import { pageOrderD1 } from "@/lib/list/page-order.d1";
import { orgScope } from "@/lib/tenant/org-scope.d1";
import { listPayments, loadOwnerOptions, settleStaleOnView, stripeRuntime } from "@/lib/wire/payments-pages.d1";
import { visible } from "@/lib/wire/viewer.d1";
import { PAYMENT_CARD_ICONS, type PaymentCardIcon } from "../components/payment-card-icons";
import { guard } from "./guarded";

const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);
type Query = ReturnType<typeof query>;

const iconName = (icon: LucideIcon | undefined) => (Object.keys(PAYMENT_CARD_ICONS) as PaymentCardIcon[]).find((name) => PAYMENT_CARD_ICONS[name] === icon);

async function cards(tab: PaymentsTab, sp: Query) {
  const items = await cardsFor(tab, sp, requestNow());
  return items.map((c) => ({ label: c.label, value: c.value, hint: c.hint, tone: c.tone, href: c.href, icon: iconName(c.icon) }));
}

const ownerFacet = async () => [{ value: UNASSIGNED_OWNER, label: "Unassigned" }, ...(await loadOwnerOptions()).map(({ value, label }) => ({ value, label }))];

export const loadPaymentRequests = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ finance: ["manage"] });
    const [top, ownerOptions, list] = await Promise.all([cards("etransfer", data), ownerFacet(), listPayments(data, { where: eq(payments.method, "etransfer") })]);
    return { cards: top, ownerOptions, rows: list.rows, total: list.total, page: list.page, size: list.size, sort: list.sort };
  });

export const loadAllPayments = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ finance: ["manage"] });
    const [top, ownerOptions, list] = await Promise.all([cards("all", data), ownerFacet(), listPayments(data)]);
    const datedBy: "money" | "created" = data.basis === "money" ? "money" : "created";
    return { cards: top, ownerOptions, rows: list.rows, total: list.total, page: list.page, size: list.size, sort: list.sort, datedBy };
  });

export const loadStripePayments = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ finance: ["manage"] });
    const [top, list, rt] = await Promise.all([cards("stripe", data), listPayments(data, { where: eq(payments.method, "stripe") }), stripeRuntime()]);
    // No cron: settle card payments the webhook may have missed.
    after(() => settleStaleOnView(list.rows));
    return {
      cards: top,
      rows: list.rows,
      total: list.total,
      page: list.page,
      size: list.size,
      sort: list.sort,
      now: requestNow(),
      livemode: rt?.cfg.livemode ?? false,
      canRefund: await can({ finance: ["refund"] }),
    };
  });

const LEDGER_SORT_COL = {
  time: ledgerEntries.createdAt,
  customer: users.email,
  type: ledgerEntries.type,
  order: orders.publicId,
  amount: ledgerEntries.amount,
} as const;

export const loadLedger = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ finance: ["manage"] });
    const sp: Query = await withListDates(data);
    const q = sp.q?.trim();
    const sort = parseSort(sp, LEDGER_SORT_KEYS, { column: "time", dir: "desc" });
    const types = (sp.type ?? "").split(",").filter((t) => LEDGER_TYPE_OPTIONS.some((o) => o.value === t));
    const col = LEDGER_SORT_COL[sort.column];
    const { page } = parseFilterState([], sp);
    // Clients are scoped through the order, as the payment KPIs are; an entry with no order is not any client's to see.
    const scope = orgScope(orders.organizationId, await visible());
    const where = and(
      scope,
      types.length ? inArray(ledgerEntries.type, types as never[]) : undefined,
      epochBoundsWhere(ledgerEntries.createdAt, sp),
      q
        ? or(like(ledgerEntries.memo, `%${q}%`), like(users.email, `%${q}%`), like(orders.publicId, `%${q}%`), sql`cast(${ledgerEntries.type} as text) like ${`%${q}%`}`)
        : undefined,
    );
    const [top, [count], rows] = await Promise.all([
      cards("ledger", data),
      db
        .select({ total: sql<number>`cast(count(*) as integer)` })
        .from(ledgerEntries)
        .leftJoin(users, eq(users.id, ledgerEntries.userId))
        .leftJoin(orders, eq(orders.id, ledgerEntries.orderId))
        .where(where),
      db
        .select({
          publicId: ledgerEntries.publicId,
          createdAt: ledgerEntries.createdAt,
          direction: ledgerEntries.direction,
          type: ledgerEntries.type,
          amount: ledgerEntries.amount,
          memo: ledgerEntries.memo,
          email: users.email,
          orderPublicId: orders.publicId,
        })
        .from(ledgerEntries)
        .leftJoin(users, eq(users.id, ledgerEntries.userId))
        .leftJoin(orders, eq(orders.id, ledgerEntries.orderId))
        .where(where)
        .orderBy(...pageOrderD1(sort.dir, col, ledgerEntries.id))
        .limit(page.size)
        .offset(pageOffset(page.page, page.size)),
    ]);
    return { cards: top, rows, total: count!.total, page: page.page, size: page.size, sort };
  });

const LOG_CMP = {
  time: (r: LogRow) => r.createdAt,
  event: (r: LogRow) => r.type,
  order: (r: LogRow) => r.orderPublicId ?? "",
  by: (r: LogRow) => r.actorEmail ?? "",
} as const;

// Two tables merged in memory: each yields its first (offset + size) rows, then the union is sorted and sliced.
export const loadProviderLogs = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ finance: ["manage"] });
    const sp: Query = await withListDates(data);
    const q = sp.q?.trim();
    const sort = parseSort(sp, LOG_SORT_KEYS, { column: "time", dir: "desc" });
    const picked = (sp.event ?? "").split(",").filter((e) => LOG_EVENT_OPTIONS.some((o) => o.value === e));
    const wantStripe = picked.length === 0 || picked.includes(STRIPE_EVENT_FILTER);
    const activityTypes = picked.filter((e) => e !== STRIPE_EVENT_FILTER);
    const wantActivity = picked.length === 0 || activityTypes.length > 0;
    const actor = alias(users, "actor");

    const { page } = parseFilterState([], sp);
    const take = (page.page + 1) * page.size;
    const dir = sort.dir === "asc" ? asc : desc;

    const scope = orgScope(orders.organizationId, await visible());
    const actWhere = and(
      scope,
      inArray(orderActivities.type, activityTypes.length ? (activityTypes as never[]) : ["payment_claimed", "payment_verified", "payment_rejected"]),
      epochBoundsWhere(orderActivities.createdAt, sp),
      q ? or(like(orders.publicId, `%${q}%`), like(orderActivities.note, `%${q}%`), like(actor.email, `%${q}%`)) : undefined,
    );
    const evWhere = and(
      scope,
      epochBoundsWhere(stripeEvents.receivedAt, sp),
      q ? or(like(orders.publicId, `%${q}%`), like(stripeEvents.type, `%${q}%`), like(stripeEvents.error, `%${q}%`), like(stripeEvents.eventId, `%${q}%`)) : undefined,
    );
    const actCol = { time: orderActivities.createdAt, event: orderActivities.type, order: orders.publicId, by: actor.email }[sort.column];
    const evCol = { time: stripeEvents.receivedAt, event: stripeEvents.type, order: orders.publicId, by: sql`${"Stripe"}` }[sort.column];

    const [top, actCount, actRows, evCount, evRows] = await Promise.all([
      cards("logs", data),
      wantActivity
        ? db
            .select({ total: sql<number>`cast(count(*) as integer)` })
            .from(orderActivities)
            .innerJoin(orders, eq(orders.id, orderActivities.orderId))
            .leftJoin(actor, eq(actor.id, orderActivities.createdBy))
            .where(actWhere)
        : [{ total: 0 }],
      wantActivity
        ? db
            .select({
              publicId: orderActivities.publicId,
              createdAt: orderActivities.createdAt,
              type: orderActivities.type,
              note: orderActivities.note,
              actorEmail: actor.email,
              orderPublicId: orders.publicId,
            })
            .from(orderActivities)
            .innerJoin(orders, eq(orders.id, orderActivities.orderId))
            .leftJoin(actor, eq(actor.id, orderActivities.createdBy))
            .where(actWhere)
            .orderBy(dir(actCol), dir(orderActivities.id))
            .limit(take)
        : [],
      wantStripe
        ? db
            .select({ total: sql<number>`cast(count(*) as integer)` })
            .from(stripeEvents)
            .leftJoin(payments, eq(payments.id, stripeEvents.paymentId))
            .leftJoin(orders, eq(orders.id, payments.orderId))
            .where(evWhere)
        : [{ total: 0 }],
      wantStripe
        ? db
            .select({
              eventId: stripeEvents.eventId,
              receivedAt: stripeEvents.receivedAt,
              type: stripeEvents.type,
              error: stripeEvents.error,
              processedAt: stripeEvents.processedAt,
              paymentPublicId: payments.publicId,
              orderPublicId: orders.publicId,
            })
            .from(stripeEvents)
            .leftJoin(payments, eq(payments.id, stripeEvents.paymentId))
            .leftJoin(orders, eq(orders.id, payments.orderId))
            .where(evWhere)
            .orderBy(dir(evCol), dir(stripeEvents.eventId))
            .limit(take)
        : [],
    ]);

    const merged: LogRow[] = [
      ...actRows.map((r) => ({ key: r.publicId, createdAt: r.createdAt, type: r.type, note: r.note, actorEmail: r.actorEmail, orderPublicId: r.orderPublicId, failedEventId: null, checkPaymentId: null })),
      ...evRows.map((r) => ({
        key: r.eventId,
        createdAt: r.receivedAt,
        type: `stripe:${r.type}`,
        note: [r.paymentPublicId, r.error ?? "processed"].filter(Boolean).join(" · "),
        actorEmail: "Stripe",
        orderPublicId: r.orderPublicId,
        failedEventId: r.error && !r.processedAt ? r.eventId : null,
        checkPaymentId: r.error && r.processedAt ? r.paymentPublicId : null,
      })),
    ];
    const key = LOG_CMP[sort.column];
    const sign = sort.dir === "asc" ? 1 : -1;
    merged.sort((a, b) => (key(a) < key(b) ? -sign : key(a) > key(b) ? sign : 0));
    return { cards: top, rows: merged.slice(pageOffset(page.page, page.size), take), total: actCount[0]!.total + evCount[0]!.total, page: page.page, size: page.size, sort };
  });

import type { Bound } from "@/lib/runtime/bound";
import { formatMoney, tzOffsetMinutes, zonedDateIso } from "@foundry/commons";
import { dayRange } from "@foundry/commons/util/dates";
import type { listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service.d1";
import { formatDateOnly } from "@/lib/format/datetime";
import { displayName } from "@/lib/inquiries/display";
import type { inquiriesService } from "@/lib/wire/inquiries.d1";
import type { listOrdersPage } from "@/lib/orders/orders-list.d1";
import { paymentMethodLabel, type PaymentMethod } from "@/lib/payments/method-label";
import { inStatuses, PENDING, type PaymentStatus } from "@/lib/payments/status";
import type { RenewalsFilter } from "@/lib/renewals/filters";
import type { listRenewals } from "@/lib/renewals/renewals.service.d1";
import type { ticketsService } from "@/lib/wire/tickets.d1";
import { categoryLabel } from "@/lib/support/ticket-taxonomy";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import { OVERVIEW_KINDS, TODAY_LIMIT, type TodayItem, type TodayKind } from "@/lib/today/types";

/** What the Today queue reads, so one body of logic serves both the Postgres and the D1 store. */
export type TodayDeps = {
  timezone(): Promise<string>;
  countReviewPayments(visible: Visible): Promise<number>;
  listReviewPayments(visible: Visible, limit: number): Promise<ReviewPayment[]>;
  listMissedDeliveries: Bound<typeof listMissedDeliveries>;
  countMissedDeliveries(visible: Visible): Promise<number>;
  countPaymentReviewOrders(visible: Visible): Promise<number>;
  listRenewals(...a: Parameters<Bound<typeof listRenewals>>): Promise<{ items: { orderPublicId: string; customerName: string; planName: string; lastTiffin: string | null }[]; total: number }>;
  listOrdersPage: Bound<typeof listOrdersPage>;
  listQueuePage(visible: Visible, size: number, overdue: boolean): ReturnType<typeof ticketsService.listQueuePage>;
  listNewInquiries(visible: Visible, limit: number): ReturnType<typeof inquiriesService.listNew>;
  countNewInquiries(visible: Visible): ReturnType<typeof inquiriesService.countNew>;
};

export type ReviewPayment = {
  orderId: string;
  deploymentId: string;
  customer: string;
  paymentId: string;
  amount: string;
  method: PaymentMethod;
  reference: string | null;
  status: PaymentStatus;
  createdAt: number;
  proofUrl: string | null;
};

const empty = noVisibleOrgs;

/** Rows per type in the mixed queue, so one large backlog cannot hide every other type. */
export const PER_KIND_MIXED = 8;

export function dayStartMs(iso: string, tz: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!);
  return guess - tzOffsetMinutes(tz, guess) * 60000;
}

const weekday = (iso: string) => formatDateOnly(iso, { mode: "weekdayShort" });
const monthDay = (iso: string) => formatDateOnly(iso, { mode: "short" });

export function rankTodayItems(items: TodayItem[]): TodayItem[] {
  return items.toSorted((a, b) => a.urgency - b.urgency || a.since - b.since || a.key.localeCompare(b.key));
}


const PAYMENT_STATUS_LABEL: Record<string, string> = { pending_verification: "claimed, to verify", awaiting_payment: "awaiting payment" };

/** Plans ending in 2 days or less with no later plan: the renewals still winnable. */
const NO_RANGE = { by: "last", fromIso: null, toIso: null, fromMs: null, toMs: null } as const;
const ENDING_FILTER: RenewalsFilter = { tab: "renewals", type: "regular", track: null, followUp: null, dateBy: "last", ending: 2, ended: null, status: "not_renewed", renewed: null, from: null, to: null, q: "" };

const renewalsPage = (d: TodayDeps, visible: Visible, today: string, tz: string, size: number) => {
  const day = dayRange(today, tz);
  return d.listRenewals(visible, ENDING_FILTER, today, { page: 0, size }, NO_RANGE, { dayStart: day.start, dayEnd: day.end });
};
const lookoutPage = (d: TodayDeps, visible: Visible, size: number) =>
  d.listOrdersPage(undefined, { page: 0, size }, { column: "flagged", dir: "desc" }, visible, { lookOutOnly: true, hidePayments: true });

type Source = (d: TodayDeps, visible: Visible, now: number, today: string, tz: string) => Promise<TodayItem[]>;

const SOURCES: Record<TodayKind, Source> = {
  async missed(d, visible, _now, _today, tz) {
    const rows = (await d.listMissedDeliveries(visible)).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)).slice(0, TODAY_LIMIT);
    return rows.map((r) => ({
      kind: "missed", key: `missed:${r.deliveryPublicId}`, who: r.customerName,
      what: `${weekday(r.deliveryDate)} not confirmed · ${r.planName}`,
      since: dayStartMs(r.deliveryDate, tz), urgency: 1, href: `/dashboard/orders/${r.orderPublicId}`,
    }));
  },
  async ticket(d, visible) {
    const [overdue, all] = await Promise.all([d.listQueuePage(visible, TODAY_LIMIT, true), d.listQueuePage(visible, TODAY_LIMIT, false)]);
    const item = (r: (typeof overdue.items)[number], urgency: 1 | 3): TodayItem => ({
      kind: "ticket", key: `ticket:${r.publicId}`, who: r.customerName ?? "Customer",
      what: `${categoryLabel(r.category)} · ${r.subject}`,
      since: urgency === 1 ? (r.lastMessageAt ?? r.createdAt) : r.createdAt, urgency, href: `/dashboard/tickets/${r.publicId}`,
    });
    return [...overdue.items.map((r) => item(r, 1)), ...all.items.filter((r) => !r.overdue).map((r) => item(r, 3))];
  },
  async payment(d, visible) {
    const rows = await d.listReviewPayments(visible, TODAY_LIMIT);
    return rows.map((r): TodayItem => {
      const method = paymentMethodLabel(r.method);
      return {
        kind: "payment", key: `payment:${r.paymentId}`, who: r.customer,
        what: `${method} ${formatMoney(Number(r.amount))} · ${PAYMENT_STATUS_LABEL[r.status] ?? r.status}`,
        since: r.createdAt, urgency: 2, href: `/dashboard/orders/${r.orderId}`,
        // Same rule as the order page's Verify: not a card payment, and claimed or still awaiting payment.
        canVerify: r.method !== "stripe" && (inStatuses(PENDING, r.status)),
        payment: { orderId: r.orderId, paymentId: r.paymentId, amount: r.amount, method, reference: r.reference, proofUrl: r.proofUrl, status: r.status },
      };
    });
  },
  async renewal(d, visible, _now, today, tz) {
    const page = await renewalsPage(d, visible, today, tz, TODAY_LIMIT);
    // The ending-soon filter already excludes a plan with no tiffins; this only narrows the type.
    return page.items.filter((r) => r.lastTiffin !== null).map((r) => ({
      kind: "renewal", key: `renewal:${r.orderPublicId}`, who: r.customerName,
      what: `${r.planName} ends ${monthDay(r.lastTiffin!)}`,
      since: dayStartMs(r.lastTiffin!, tz), urgency: 2, href: "/dashboard/renewals?ending=2",
    }));
  },
  async lookout(d, visible) {
    const page = await lookoutPage(d, visible, TODAY_LIMIT);
    return page.items.map((r) => ({
      kind: "lookout", key: `lookout:${r.publicId}`, who: r.fullName, what: r.lookOutNote?.trim() || "Look out for",
      since: r.lookOutAt ?? r.createdAt, urgency: 3, href: `/dashboard/orders/${r.publicId}`,
    }));
  },
  async inquiry(d, visible) {
    const rows = await d.listNewInquiries(visible, TODAY_LIMIT);
    return rows.map((r) => ({
      kind: "inquiry", key: `inquiry:${r.publicId}`, who: displayName(r), what: `New lead · ${r.source}`,
      since: r.createdAt, urgency: 3, href: `/dashboard/inquiries/${r.publicId}`,
    }));
  },
};

/**
 * The open items, most urgent first, at most 50. Each source is read with a limit of 50 before the merge,
 * so the global top 50 is right. A source that throws drops only its kind (returned in `failed`).
 */
export async function getTodayQueue(d: TodayDeps, visible: Visible, now: number, kinds: readonly TodayKind[] = OVERVIEW_KINDS) {
  if (empty(visible)) return { items: [] as TodayItem[], failed: [] as TodayKind[] };
  const timezone = await d.timezone();
  const today = zonedDateIso(now, timezone);
  const settled = await Promise.allSettled(kinds.map((k) => SOURCES[k](d, visible, now, today, timezone)));
  const items: TodayItem[] = [];
  const failed: TodayKind[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else {
      failed.push(kinds[i]!);
      console.error(`[today] ${kinds[i]} source failed`, r.reason);
    }
  });
  // Mixed view: the most urgent few of each type. A single type (the facet) lists up to 50.
  const mixed = kinds.length > 1;
  const shown = mixed
    ? kinds.flatMap((k) => rankTodayItems(items.filter((i) => i.kind === k)).slice(0, PER_KIND_MIXED))
    : items;
  return { items: rankTodayItems(shown).slice(0, TODAY_LIMIT), failed };
}

export type TodayCounts = {
  /** Exact total per queue type; null when that count failed. */
  byKind: Record<TodayKind, number | null>;
  /** Orders (not payments) with a payment waiting: the To verify tile. */
  toVerify: number | null;
  openTickets: number | null;
  overdueTickets: number | null;
  endingPlans: number | null;
  missed: number | null;
};

const settle = async <T,>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch (e) {
    console.error("[today] count failed", e);
    return null;
  }
};

/** Per-type totals and tile values. */
export async function getTodayCounts(d: TodayDeps, visible: Visible, today: string): Promise<TodayCounts> {
  if (empty(visible)) {
    return { byKind: { payment: 0, missed: 0, ticket: 0, renewal: 0, lookout: 0, inquiry: 0 }, toVerify: 0, openTickets: 0, overdueTickets: 0, endingPlans: 0, missed: 0 };
  }
  const timezone = await d.timezone();
  const [payment, toVerify, missed, tickets, renewal, lookout, inquiry] = await Promise.all([
    settle(d.countReviewPayments(visible)),
    settle(d.countPaymentReviewOrders(visible)),
    settle(d.countMissedDeliveries(visible)),
    settle(d.listQueuePage(visible, 1, false)),
    settle(renewalsPage(d, visible, today, timezone, 1)),
    settle(lookoutPage(d, visible, 1)),
    settle(d.countNewInquiries(visible)),
  ]);
  return {
    byKind: { payment, missed, ticket: tickets?.total ?? null, renewal: renewal?.total ?? null, lookout: lookout?.total ?? null, inquiry },
    toVerify,
    openTickets: tickets?.total ?? null,
    overdueTickets: tickets?.overdueCount ?? null,
    endingPlans: renewal?.total ?? null,
    missed,
  };
}

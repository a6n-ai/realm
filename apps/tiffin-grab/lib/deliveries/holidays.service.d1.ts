// D1 sibling of holidays.service.ts. The four transactions (apply, undo, place, dismiss) already live in the calendar core
// (calendar/holidays-admin.ts: one locked, guarded commit per order); this file exposes them under the service's names, adds the customer
// notices as hooks that ride each order's commit, and ports the readers.
import { NotFoundError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { createLogger } from "@foundry/commons/logger";
import { and, asc, desc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { ENDED, RUNNING, inOrderStatuses } from "@/lib/orders/status";
import { orderTemplateVars } from "@/lib/notifications/events";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { humanDate } from "@/lib/deliveries/view";
import { deliveryState, engineStatus } from "@/lib/relay/delivery-state.d1";
import { cutoffAtFor, cutoffSettingsFor } from "@/lib/settings/cutoff-hour";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { defaultOrgIdD1 } from "@/lib/staff/default-owner.d1";
import { orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import type { Calendar } from "./calendar/calendar";
import { d1CalendarDeps } from "./calendar/deps.d1";
import { previewPlacementForOrder, type HolidayApplied, type HolidayUndone } from "./calendar/holiday-apply";
import { HOLIDAY_DISMISSED_NOTE, type HolidayHooks, type HolidayRecord } from "./calendar/holidays-admin";

export {
  createHoliday, dismissHolidayDay, placeHolidayDay, previewHoliday, reapplyHoliday, removeHoliday, renameHoliday,
  type HolidayAdminDeps, type HolidayHooks, type HolidayRun,
} from "./calendar/holidays-admin";

export type HolidayRow = { publicId: string; date: string; name: string; organizationId: string; organizationName: string; closed: number; declaredBy: string | null; createdAt: number };
export type NeedsPlacingRow = {
  deliveryPublicId: string; date: string; holidayPublicId: string; holidayName: string;
  orderPublicId: string; orderCode: string; customerName: string; tiffins: number;
  /** A trial: never auto-placed. */
  trial: boolean;
  /** A hold tagged after the fact (the day already passed). */
  held: boolean;
  /** Why the automatic pass left it. */
  why: string;
  /** Where Place would put it from `minDate`; null when the plan has no free weekday in reach. */
  canGo: string[] | null;
  /** Every day Place may start from: the plan's next free days from `minDate`. */
  options: string[];
  /** Days of `canGo` that another plan of the customer already holds. */
  clash: string[];
  /** First day the customer's cutoff still allows; the Place picker starts here. */
  minDate: string;
  /** The closure notice sent to this customer for this day; null when none was queued. */
  mail: { status: string; error: string | null } | null;
};

const log = createLogger("holidays");

const sees = (visible: Visible) => visible === "all" || visible.length > 0;
const scope = (visible: Visible) => orgScope(s.holidays.organizationId, visible);

// ---- customer notices (ride the order's own commit through `cal.also`) ----

const joinDays = (days: string[]) => (days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0]!);

/** The rows an outbox prefix match needs: `substr` instead of LIKE, so the `_` in public ids is never a wildcard. */
const keysStartingWith = async (db: Db, prefix: string): Promise<string[]> =>
  (await db.select({ key: s.relayOutbox.idempotencyKey }).from(s.relayOutbox).where(sql`substr(${s.relayOutbox.idempotencyKey}, 1, ${prefix.length}) = ${prefix}`)).map((r) => r.key);

/** Whether this order's customer was sent a closure notice covering the holiday's date. */
async function wasTold(db: Db, orderId: string, holiday: HolidayRecord): Promise<boolean> {
  if ((await keysStartingWith(db, `holiday:${holiday.id}:${orderId}:`)).length > 0) return true;
  return (await keysStartingWith(db, `holiday:${orderId}:`)).some((key) => {
    const [, , , first, last] = key.split(":");
    return first! <= holiday.date && holiday.date <= last!;
  });
}

/**
 * Both hooks queue their mail through `noticeStatementsD1` and add it to the order's batch, so a closure and its notice land together or not
 * at all. One notice per order, however many days were closed: a single day is keyed by its holiday, several by the order with the first and last day.
 */
export function holidayHooksD1(db: Db): Required<HolidayHooks> {
  return {
    async declared(cal: Calendar, own: HolidayApplied[], told: HolidayRecord[]) {
      const order = cal.order;
      const holiday = told.find((h) => h.id === own[0]!.holidayId)!;
      const added = own.flatMap((a) => a.extraDates);
      const waiting = own.some((a) => a.needsPlacing != null);
      // An emptied carrier holds no tiffin: there is nothing to tell the customer.
      if (added.length === 0 && !waiting) return;
      const [user] = await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, order.userId!)).limit(1);
      const many = own.length > 1;
      const date = joinDays(own.map((a) => humanDate(a.date)));
      let movedTo = many ? "Our team will place them" : "Our team will place it";
      let lastDate = "";
      let outcome = `Our kitchen is closed on ${date}. Our team will place ${many ? "those tiffins on new days" : "that tiffin on a new day"}.`;
      if (!waiting) {
        const last = cal.tail();
        movedTo = added.map(humanDate).join(", ");
        lastDate = last ? humanDate(last) : movedTo;
        outcome = `${many ? "Your tiffins for those days are" : "Your tiffin for that day is"} added back at the end of your plan (${movedTo}). Your plan now ends ${lastDate}.`;
      } else if (added.length > 0) {
        movedTo = `${added.map(humanDate).join(", ")}; our team will place the rest`;
        outcome = `Our kitchen is closed on ${date}. Some tiffins are added back at the end of your plan (${movedTo}).`;
      }
      if (many && !waiting) outcome = `Our kitchen is closed on ${date}. ${outcome}`;
      // The mail's lead already says when the kitchen is closed, and two long date lists are unreadable.
      if (own.length > 3) {
        outcome = !waiting
          ? `Your tiffins are added back at the end of your plan, on ${added.length} days from ${humanDate(added[0]!)} to ${humanDate(added.at(-1)!)}. Your plan now ends ${lastDate}.`
          : added.length > 0
            ? "Some of your tiffins are added back at the end of your plan, and our team will place the rest."
            : "Our team will place those tiffins on new days.";
      }
      const [first, last] = [own[0]!.date, own.at(-1)!.date];
      // The stored templates print `date` in the email subject, so a long list is summed up.
      const shortDate = own.length > 3 ? `${own.length} of your delivery days between ${humanDate(first)} and ${humanDate(last)}` : date;
      for (const stmt of await noticeStatementsD1(db, {
        event: "holiday_declared",
        recipientId: order.userId!,
        title: `Closed on ${shortDate}: ${holiday.name}`,
        body: outcome,
        href: "/me/deliveries",
        data: { order: orderTemplateVars(order.deploymentId ?? "", user?.name, { holidayName: holiday.name, date: shortDate, movedTo, lastDate, outcome }) },
        dedupeKey: many ? `holiday:${order.id}:${holiday.id}:${first}:${last}` : `holiday:${holiday.id}:${order.id}`,
      }, { now: cal.now })) cal.also(stmt);
    },

    async removed(cal: Calendar, holiday: HolidayRecord, undone: HolidayUndone) {
      const order = cal.order;
      if (order.userId == null) return;
      // Only a customer who was told about the closure hears about the reopening.
      if (!(await wasTold(db, order.id, holiday))) return;
      const [user] = await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, order.userId)).limit(1);
      const date = humanDate(holiday.date);
      // The days the holiday added for this order's closed date that are still there (undo removes them when it restores the day).
      const sources = new Set([...cal.deliveries.values()].filter((r) => r.deliveryDate === holiday.date).map((r) => r.id));
      const extras = [...cal.deliveries.values()].filter((r) => r.holidayExtraForDeliveryId != null && sources.has(r.holidayExtraForDeliveryId)).map((r) => r.deliveryDate).sort();
      const lifted = `Our closure on ${date} has been lifted, but your delivery for that date is not going out.`;
      const outcome = undone.restored.length > 0
        ? `The kitchen is open on ${date} after all, so your delivery goes out that day and nothing is added at the end of your plan.`
        : undone.owed.length === 0 && extras.length > 0
          ? `${lifted} Your extra day on ${extras.map(humanDate).join(", ")} stays, so you keep every tiffin.`
          : `${lifted} Our team will place that tiffin on a new day.`;
      for (const stmt of await noticeStatementsD1(db, {
        event: "holiday_removed",
        recipientId: order.userId,
        title: `Update on ${date}`,
        body: outcome,
        href: "/me/deliveries",
        data: { order: orderTemplateVars(order.deploymentId ?? "", user?.name, { holidayName: holiday.name, date, outcome }) },
        dedupeKey: `holiday_removed:${holiday.id}:${order.id}`,
      }, { now: cal.now })) cal.also(stmt);
    },
  };
}

// ---- readers ----

export type HolidayOutcome =
  | { kind: "placed"; dates: string[] }
  | { kind: "moved"; date: string; merged: boolean }
  | { kind: "needs_placing"; trial: boolean }
  | { kind: "dismissed" }
  | { kind: "back_on" }
  | { kind: "cancelled" };

export type HolidayClosedRow = {
  deliveryPublicId: string; orderPublicId: string; orderCode: string; customerName: string; tiffins: number; outcome: HolidayOutcome;
};

export type HolidayDetail = {
  holiday: Omit<HolidayRow, "closed"> & { notifiedAt: number | null };
  rows: HolidayClosedRow[];
  stats: { closed: number; placed: number; needsPlacing: number; dismissed: number; customers: number };
};

/** Where a closed day's tiffin went, from the links the holiday, Move and Place leave behind. */
export function holidayOutcome(r: {
  status: string; tiffinUnits: number; orderStatus: string; trial: boolean; dismissed: boolean;
  extraDates: string[]; makeupDate: string | null; mergedDate: string | null;
}): HolidayOutcome {
  if (r.extraDates.length > 0) return { kind: "placed", dates: r.extraDates.toSorted() };
  if (r.makeupDate) return { kind: "moved", date: r.makeupDate, merged: false };
  if (r.mergedDate) return { kind: "moved", date: r.mergedDate, merged: true };
  if (r.dismissed) return { kind: "dismissed" };
  if (r.status === "scheduled") return { kind: "back_on" };
  if (r.status === "cancelled" || inOrderStatuses(ENDED, r.orderStatus) || r.tiffinUnits === 0) return { kind: "cancelled" };
  return { kind: "needs_placing", trial: r.trial };
}

const DISMISSED = sql`exists (select 1 from order_activities da where da.delivery_id = ${s.deliveries.id} and da.type = 'note' and substr(da.note, 1, ${HOLIDAY_DISMISSED_NOTE.length}) = ${HOLIDAY_DISMISSED_NOTE})`;
const MOVED_AWAY = sql`(${s.deliveries.mergedIntoDeliveryId} is not null or exists (select 1 from deliveries mv where mv.makeup_for_delivery_id = ${s.deliveries.id} or mv.holiday_extra_for_delivery_id = ${s.deliveries.id}))`;

export async function getHolidayDetail(db: Db, id: string, visible: Visible): Promise<HolidayDetail> {
  if (!sees(visible)) throw new NotFoundError("Holiday not found");
  const [holiday] = await db.select().from(s.holidays).where(and(eq(s.holidays.id, id), scope(visible))).limit(1);
  if (!holiday) throw new NotFoundError("Holiday not found");
  const [[meta], rows] = await Promise.all([
    db.select({ organizationName: s.organization.name, declaredBy: s.users.name }).from(s.holidays)
      .innerJoin(s.organization, eq(s.organization.id, s.holidays.organizationId))
      .leftJoin(s.users, eq(s.users.id, s.holidays.createdBy))
      .where(eq(s.holidays.id, holiday.id)).limit(1),
    db.select({
      deliveryPublicId: s.deliveries.publicId, status: s.deliveries.status, tiffinUnits: s.deliveries.tiffinUnits,
      orderPublicId: s.orders.publicId, orderCode: s.orders.deploymentId, customerName: s.orders.fullName,
      orderStatus: s.orders.status, trialLength: s.orders.trialLength,
      dismissed: sql<number>`${DISMISSED}`,
      extraDates: sql<string | null>`(select group_concat(delivery_date) from (select x.delivery_date from deliveries x where x.holiday_extra_for_delivery_id = ${s.deliveries.id} order by x.delivery_date))`,
      makeupDate: sql<string | null>`(select min(m.delivery_date) from deliveries m where m.makeup_for_delivery_id = ${s.deliveries.id})`,
      mergedDate: sql<string | null>`(select t.delivery_date from deliveries t where t.id = ${s.deliveries.mergedIntoDeliveryId})`,
    }).from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(eq(s.deliveries.holidayId, holiday.id))
      .orderBy(asc(s.orders.fullName), asc(s.orders.deploymentId)),
  ]);
  const closed: HolidayClosedRow[] = rows.map((r) => ({
    deliveryPublicId: r.deliveryPublicId, orderPublicId: r.orderPublicId, orderCode: r.orderCode ?? "", customerName: r.customerName, tiffins: r.tiffinUnits,
    outcome: holidayOutcome({ ...r, dismissed: !!r.dismissed, extraDates: r.extraDates ? r.extraDates.split(",") : [], trial: r.trialLength != null }),
  }));
  const count = (kind: HolidayOutcome["kind"]) => closed.filter((c) => c.outcome.kind === kind).length;
  return {
    holiday: {
      publicId: holiday.id, date: holiday.date, name: holiday.name, organizationId: holiday.organizationId,
      organizationName: meta?.organizationName ?? "", declaredBy: meta?.declaredBy ?? null, createdAt: holiday.createdAt as unknown as number, notifiedAt: holiday.notifiedAt as unknown as number | null,
    },
    rows: closed,
    stats: {
      closed: closed.length,
      placed: count("placed") + count("moved"),
      needsPlacing: count("needs_placing"),
      dismissed: count("dismissed"),
      customers: new Set(closed.map((c) => c.orderPublicId)).size,
    },
  };
}

export async function listHolidays(db: Db, visible: Visible): Promise<HolidayRow[]> {
  if (!sees(visible)) return [];
  return db.select({
    publicId: s.holidays.id, date: s.holidays.date, name: s.holidays.name, organizationId: s.holidays.organizationId,
    organizationName: s.organization.name, createdAt: s.holidays.createdAt, declaredBy: s.users.name,
    closed: sql<number>`(select count(*) from deliveries where deliveries.holiday_id = ${s.holidays.id})`,
  }).from(s.holidays)
    .innerJoin(s.organization, eq(s.organization.id, s.holidays.organizationId))
    .leftJoin(s.users, eq(s.users.id, s.holidays.createdBy))
    .where(scope(visible)).orderBy(desc(s.holidays.date)) as unknown as Promise<HolidayRow[]>;
}

/** Closed days whose tiffins have nowhere to go yet, on plans that are still running. */
export async function listNeedsPlacing(db: Db, visible: Visible, now = Date.now()): Promise<NeedsPlacingRow[]> {
  if (!sees(visible)) return [];
  const rows = await db.select({
    deliveryPublicId: s.deliveries.publicId, date: s.deliveries.deliveryDate, status: s.deliveries.status, tiffins: s.deliveries.tiffinUnits,
    holidayPublicId: s.holidays.id, holidayName: s.holidays.name,
    orderId: s.orders.id, orderPublicId: s.orders.publicId, orderCode: s.orders.deploymentId, customerName: s.orders.fullName, trialLength: s.orders.trialLength,
    userId: s.orders.userId, foodCategory: s.plans.foodCategory,
  }).from(s.deliveries)
    .innerJoin(s.holidays, eq(s.holidays.id, s.deliveries.holidayId))
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(
      inArray(s.deliveries.status, ["paused", "skipped"]), gt(s.deliveries.tiffinUnits, 0), sql`not ${MOVED_AWAY}`, sql`not ${DISMISSED}`,
      inArray(s.orders.status, [...RUNNING]), scope(visible),
    ))
    .orderBy(desc(s.holidays.date), asc(s.orders.deploymentId));
  if (rows.length === 0) return [];
  const settings = await getAppSettingsD1(db, now);
  const todayIso = appTodayIso(settings.timezone, now);
  const notices = await closureNotices(db, rows.flatMap((r) => (r.userId == null ? [] : [r.userId])));
  const deps = d1CalendarDeps(db);
  return Promise.all(rows.map(async ({ status, trialLength, orderCode, orderId, userId, foodCategory, ...r }) => {
    const minDate = firstOpenDay(todayIso, cutoffSettingsFor(settings, foodCategory), now);
    const plan = await previewPlacementForOrder(db, orderId, deps, r.tiffins, minDate, now).catch((err) => {
      log.error({ err, order: orderCode }, "placement preview failed");
      return null;
    }) ?? { why: "Could not work out where it can go.", days: null, options: [], clash: [] };
    return {
      ...r, orderCode: orderCode ?? "", minDate, trial: trialLength != null, held: status === "skipped",
      why: status === "skipped" && trialLength == null ? "Kitchen was closed that day; the tiffin is still held." : plan.why,
      canGo: plan.days, options: plan.options, clash: plan.clash.map((c) => c.date),
      mail: notices.filter((n) => n.userId === userId).find((n) => noticeCovers(n.key, r.orderPublicId, r.holidayPublicId, r.date)) ?? null,
    };
  }));
}

/** `placeHolidayExtras` skips a day whose cutoff passed, so the picker must not offer one (a weekly cutoff can close a whole week). */
function firstOpenDay(from: string, cut: ReturnType<typeof cutoffSettingsFor>, now: number): string {
  let date = from;
  for (let i = 0; i < 28 && isCutoffPassed(cutoffAtFor(date, cut), now); i++) date = addDaysIso(date, 1);
  return date;
}

/** Closure notices to these customers with their delivery state: Relay's view wins over the local row, like the renewal reminders. */
async function closureNotices(db: Db, userIds: string[]): Promise<{ userId: string; key: string; status: string; error: string | null }[]> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];
  const engine = await db.select({ userId: s.notificationOutbox.recipientId, key: s.notificationOutbox.dedupeKey, status: s.notificationOutbox.status, error: s.notificationOutbox.lastError })
    .from(s.notificationOutbox).where(and(eq(s.notificationOutbox.event, "holiday_declared"), sql`${s.notificationOutbox.recipientId} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`));
  const local = await db.select({ userId: s.relayOutbox.recipientId, key: s.relayOutbox.idempotencyKey, status: s.relayOutbox.status, error: s.relayOutbox.lastError })
    .from(s.relayOutbox).where(and(eq(s.relayOutbox.event, "holiday_declared"), sql`${s.relayOutbox.recipientId} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`));
  const state = await deliveryState(db, local.map((r) => r.key));
  return [
    ...engine.flatMap((r) => (r.userId == null || r.key == null ? [] : [{ ...r, userId: r.userId, key: r.key }])),
    ...local.flatMap((r) => {
      if (r.userId == null) return [];
      const st = state.get(r.key);
      return [{ userId: r.userId, key: r.key, status: engineStatus(st?.status ?? r.status), error: st?.error ?? r.error }];
    }),
  ];
}

/** Keys: `holiday:<holiday>:<order>[:email]` for one day, `holiday:<order>:<holiday>:<first>:<last>[:email]` for several. */
function noticeCovers(key: string, orderPublicId: string, holidayPublicId: string, date: string): boolean {
  const [, a, b, first, last] = key.split(":");
  return a === orderPublicId ? first! <= date && date <= last! : a === holidayPublicId && b === orderPublicId;
}

/** Exactly the organizations createHoliday accepts for this caller; the default client first. */
export async function listDeclarableOrganizations(db: Db, visible: Visible): Promise<{ id: string; name: string }[]> {
  if (!sees(visible)) return [];
  return db.select({ id: s.organization.id, name: s.organization.name }).from(s.organization)
    .where(orgScope(s.organization.id, visible))
    .orderBy(desc(s.organization.isDefaultLocation), asc(s.organization.name));
}

/** Banner data for the Labels and Dispatch day pages. Past holidays count: the day was closed. */
export async function holidaysOn(db: Db, date: string, visible: Visible): Promise<{ name: string; organizationName: string }[]> {
  if (!sees(visible)) return [];
  return db.select({ name: s.holidays.name, organizationName: s.organization.name }).from(s.holidays)
    .innerJoin(s.organization, eq(s.organization.id, s.holidays.organizationId))
    .where(and(eq(s.holidays.date, date), scope(visible))).orderBy(asc(s.organization.name));
}

/** Date to name for the organizations this customer has plans with; drives the move sheet. The customer is the caller's own session user. */
export async function holidayNamesForUser(db: Db, userId: string, from: string): Promise<Record<string, string>> {
  const rows = await db.selectDistinct({ date: s.holidays.date, name: s.holidays.name }).from(s.holidays)
    .innerJoin(s.orders, eq(s.orders.organizationId, s.holidays.organizationId))
    .where(and(eq(s.orders.userId, userId), gte(s.holidays.date, from)));
  return Object.fromEntries(rows.map((r) => [r.date, r.name]));
}

/** Date to name of the days a new checkout is closed. New orders are stamped with the default client. */
export async function checkoutHolidays(db: Db, from: string): Promise<Record<string, string>> {
  const defaultId = await defaultOrgIdD1(db);
  if (!defaultId) return {};
  const rows = await db.select({ date: s.holidays.date, name: s.holidays.name }).from(s.holidays)
    .where(and(eq(s.holidays.organizationId, defaultId), gte(s.holidays.date, from)));
  return Object.fromEntries(rows.map((r) => [r.date, r.name]));
}

/** Dates a new checkout cannot start on. */
export async function checkoutHolidayDates(db: Db, from: string): Promise<string[]> {
  return Object.keys(await checkoutHolidays(db, from));
}

export type HolidayPreview = { affected: number; onRoute: number; delivered: number };

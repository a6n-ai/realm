// The customer's running and upcoming plans, as the chat shows them. Only plans returned here may ever be acted on for that customer.
import { and, asc, eq, gt, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { NotFoundError, ValidationError, weekdayKey, zonedDateIso } from "@foundry/commons";
import { addDaysIso, isoToUtcDate } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { siteForPlanType } from "@/lib/brand";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { carriersFor, customerPaused } from "@/lib/deliveries/calendar/pause";
import { listPauseDays } from "@/lib/deliveries/calendar/pause-lapse";
import { isLapsedPause } from "@/lib/deliveries/calendar/reschedule";
import { makeupSourceIdsForOrder, myActiveSubscriptions, myCalendar, myDeliveries, mySubscriptionWindows, myTiffinCounts } from "@/lib/deliveries/customer-deliveries.service.d1";
import { holidayNamesForUser } from "@/lib/deliveries/holidays.service.d1";
import { dayAllowed, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { actionAvailability, buildTrips, isPastPause } from "@/lib/deliveries/view";
import { buildPlanContext, toCalendarInputs } from "@/lib/deliveries/view/adapter";
import { moveLimitDate, moveOptions, tripCounts, type MoveOption } from "@/lib/deliveries/view/move";
import { orderPaymentLocked } from "@/lib/orders/access.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { cutoffAtFor } from "@/lib/settings/cutoff-hour";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { choiceTitle } from "./replies";

export type ChatPlan = {
  orderId: string;
  title: string;
  diet: string;
  /** The shared order badge value (`orderDisplayStatus`). */
  status: string;
  left: number;
  last: string | null;
  next: { date: string; cutoffAt: number } | null;
  /** "website": chat cannot change this kind of plan. */
  changes: "ok" | "trial" | "website";
  locked: boolean;
};

/** Sorted by next delivery, plans without one last. */
export const loadChatPlans = (db: Db, userId: string, now = Date.now()): Promise<ChatPlan[]> => reading(() => read(db, userId, now));

async function reading<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    // The webhook shows these two to the customer, and here they can only be internal ones.
    if (e instanceof ValidationError || e instanceof NotFoundError) throw new Error("Could not read the customer's plans");
    throw e;
  }
}

async function read(db: Db, userId: string, now: number): Promise<ChatPlan[]> {
  const subs = await myActiveSubscriptions(db, userId, now);
  if (subs.length === 0) return [];
  const { timezone } = await getAppSettingsD1(db, now);
  const today = zonedDateIso(now, timezone);
  const d = s.deliveries;
  const [upcoming, frequencies] = await Promise.all([
    db
      .select({ orderId: d.orderId, date: d.deliveryDate, cutoffAt: d.cutoffAt })
      .from(d)
      .where(and(
        inArray(d.orderId, subs.map((x) => x.publicId)),
        eq(d.status, "scheduled"),
        gte(d.deliveryDate, today),
        gt(d.tiffinUnits, 0),
        isNull(d.mergedIntoDeliveryId),
        or(isNull(d.optimoCompletionStatus), ne(d.optimoCompletionStatus, "success")),
      ))
      .orderBy(asc(d.deliveryDate)),
    db
      .select({ orderId: s.orders.id, weekdays: s.deliveryFrequencies.weekdays })
      .from(s.orders)
      .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
      .where(eq(s.orders.userId, userId)),
  ]);
  const plans = await Promise.all(subs.map(async (sub): Promise<ChatPlan> => {
    const id = sub.publicId;
    const [counts, locked] = await Promise.all([myTiffinCounts(db, userId, id), orderPaymentLocked(db, id)]);
    const next = upcoming.find((r) => r.orderId === id);
    const website = siteForPlanType(sub.planType) !== "tiffingrab" || isQuantityOrder(sub) || isWeeklyOption({ weekdays: frequencies.find((f) => f.orderId === id)?.weekdays });
    return {
      orderId: id,
      // A custom meal's name is its whole composition.
      title: sub.mealSizeCustom ? "Custom meal" : sub.mealSizeName,
      diet: sub.tagLabel || sub.planName,
      status: sub.displayStatus,
      left: counts.remaining,
      last: counts.lastDeliveryDate,
      next: next ? { date: next.date, cutoffAt: next.cutoffAt } : null,
      changes: sub.trial ? "trial" : website ? "website" : "ok",
      locked,
    };
  }));
  const key = (p: ChatPlan) => p.next?.date ?? "9999";
  return plans.sort((a, b) => key(a).localeCompare(key(b)) || a.orderId.localeCompare(b.orderId));
}

/** One tick box. `id` is the ISO dates it stands for, joined by "+". */
export type DayChoice = { id: string; title: string };
type Choices = { days: DayChoice[]; more: boolean };

/** Meta's limit for the options of one form. */
export const MAX_CHOICES = 20;

const choices = (all: string[][], more = false): Choices => ({
  days: all.slice(0, MAX_CHOICES).map((dates) => ({ id: dates.join("+"), title: choiceTitle(dates) })),
  more: more || all.length > MAX_CHOICES,
});

/** The next days that can still be paused, one choice per eating day. */
export async function pausableDays(db: Db, orderId: string, now = Date.now()): Promise<Choices> {
  return choices((await listPauseDays(db, orderId, now)).filter((d) => !d.paused).map((d) => [d.date]));
}

/** A paused delivery that can still be resumed: its own date and every eating day on it, sorted. */
export type PausedTrip = { date: string; days: string[] };

/**
 * `unlisted`: a delivery was left out because another one also carries one of its days. Resuming goes by eating day, so picking it could
 * resume only part of the other one and send the rest to the end of the plan.
 */
export async function pausedTrips(db: Db, orderId: string, now = Date.now()): Promise<{ trips: PausedTrip[]; unlisted: boolean }> {
  const cal = await Calendar.load(db, orderId, now);
  const rows = [...(cal?.deliveries.values() ?? [])]
    .filter((r) => customerPaused(r) && !isCutoffPassed(r.cutoffAt, now) && !cal!.movedAway(r.id))
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  if (!cal || rows.length === 0) return { trips: [], unlisted: false };
  const { byEat, eats } = carriersFor(cal, rows[0]!.deliveryDate, addDaysIso(rows.at(-1)!.deliveryDate, 7));
  const trips: PausedTrip[] = [];
  let unlisted = false;
  for (const r of rows) {
    const days = [...eats.get(r.id)!.keys()].sort();
    if (days.some((d) => byEat.get(d)!.id !== r.id)) unlisted = true;
    else if (days.length) trips.push({ date: r.deliveryDate, days });
  }
  return { trips, unlisted };
}

/** The paused deliveries that can still be resumed, one choice per delivery. */
export async function resumableTrips(db: Db, orderId: string, now = Date.now()): Promise<Choices> {
  const { trips, unlisted } = await pausedTrips(db, orderId, now);
  return choices(trips.map((t) => t.days), unlisted);
}

/** One eating day whose tiffin can be moved. */
export type MoveSource = {
  deliveryId: string;
  date: string;
  title: string;
  /** The day its delivery arrives. */
  arrives: string;
  /** Tiffins for this day, and how many of them move at once (one for each person). */
  tiffins: number;
  each: number;
  /** "missed": held by the team, or it failed on the road. */
  state: "upcoming" | "paused" | "missed";
  /** Changes with every change to its delivery, so a question asked before one can be told from a new one. */
  version: string;
};
/** `date`: the day it is eaten. `joins`: another delivery already comes on `carriedOn`. */
export type MoveTarget = { date: string; carriedOn: string; joins: boolean };
export type Moves = { sources: MoveSource[]; targets(source: { deliveryId: string; date: string }): MoveTarget[] };

/**
 * What the website's Move offers on this plan, over the whole range instead of one week, less the few days the move itself would refuse.
 * Read loadChatPlans first: it turns paused days past their cutoff into holds.
 */
export const loadMoves = (db: Db, userId: string, orderId: string, now = Date.now()): Promise<Moves> => reading(() => readMoves(db, userId, orderId, now));

async function readMoves(db: Db, userId: string, orderId: string, now: number): Promise<Moves> {
  const deps = d1CalendarDeps(db);
  // The counts check that the plan is this customer's.
  const [app, counts, cal] = await Promise.all([getAppSettingsD1(db, now), myTiffinCounts(db, userId, orderId), Calendar.load(db, orderId, now)]);
  if (!cal) throw new NotFoundError("Subscription not found");
  const today = zonedDateIso(now, app.timezone);
  const [windows, holidays, cutoffs, others, makeupSources] = await Promise.all([
    mySubscriptionWindows(db, userId, today),
    holidayNamesForUser(db, userId, today),
    deps.settings(cal.order),
    deps.otherPlans(cal.order),
    makeupSourceIdsForOrder(db, orderId),
  ]);
  const ctx = buildPlanContext({ counts, cutoffHour: app.cutoffHour, timezone: app.timezone, limits: app, startDate: windows[orderId]?.first, holidays });
  const all = [...cal.deliveries.values()];
  const weekAgo = addDaysIso(today, -7);
  // Resume sends every paused day past its cutoff here, however old.
  const oldPauses = all.filter((r) => isLapsedPause(r, cal.lapsedPause) && !cal.movedAway(r.id)).map((r) => r.deliveryDate);
  const from = [weekAgo, ...oldPauses].sort()[0]!;
  const until = addDaysIso(moveLimitDate(ctx, "", today), 6);
  const [days, rows] = await Promise.all([myCalendar(db, userId, orderId, { from, until }, now, deps), myDeliveries(db, userId, from, until)]);
  const inputs = toCalendarInputs({ days, rows: rows.filter((r) => r.orderPublicId === orderId), makeupSources, categoryLabels: {} });

  const trips = buildTrips(inputs, now, ctx, orderId).filter((trip) => {
    const row = trip.deliveryId ? cal.get(trip.deliveryId) : undefined;
    if (!row || !actionAvailability(trip, now, ctx).move.ok) return false;
    if (row.deliveryDate < weekAgo && !isPastPause(trip)) return false;
    // The website offers these two and the move refuses them: a failed drop still marked scheduled, and a tiffin back in the pool.
    const failedDrop = row.status === "scheduled" && isCutoffPassed(row.cutoffAt, now);
    return !failedDrop && !(row.makeupForDeliveryId != null && row.pooledAt != null);
  });
  const sources = trips
    .flatMap((trip) => {
      const tiffins = tripCounts(trip);
      const each = Math.round(trip.units / Math.max(1, [...tiffins.values()].reduce((a, b) => a + b, 0))) || 1;
      return [...tiffins].map(([date, n]): MoveSource => ({
        deliveryId: trip.deliveryId!,
        date,
        title: choiceTitle([date]),
        arrives: trip.date,
        tiffins: n * each,
        each,
        state: trip.status === "upcoming" ? "upcoming" : trip.status === "paused" || isPastPause(trip) ? "paused" : "missed",
        version: (cal.get(trip.deliveryId!)!.updatedAt ?? 0).toString(36),
      }));
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.arrives.localeCompare(b.arrives));

  /** The website knows one cutoff hour and only the days it loaded; the move goes by each day's own cutoff and every other plan. */
  const accepted = (o: MoveOption) =>
    !o.disabledReason &&
    !isCutoffPassed(cutoffAtFor(o.carriedOn, cutoffs), now) &&
    others.onTrip(o.carriedOn) == null &&
    dayAllowed(weekdayKey(isoToUtcDate(o.carriedOn)) as DayOfWeek, counts.mealDays ?? null);

  return {
    sources,
    targets(source) {
      const trip = trips.find((t) => t.deliveryId === source.deliveryId && tripCounts(t).has(source.date));
      if (!trip) return [];
      return moveOptions(trip, days, now, ctx, today, undefined, source.date)
        .filter(accepted)
        .map((o) => ({ date: o.date, carriedOn: o.carriedOn, joins: !!o.merge && o.carriedOn !== trip.date }));
    },
  };
}

export async function moveSources(db: Db, userId: string, orderId: string, now = Date.now()): Promise<MoveSource[]> {
  return (await loadMoves(db, userId, orderId, now)).sources;
}

export async function moveTargets(db: Db, userId: string, orderId: string, source: { deliveryId: string; date: string }, now = Date.now()): Promise<MoveTarget[]> {
  return (await loadMoves(db, userId, orderId, now)).targets(source);
}

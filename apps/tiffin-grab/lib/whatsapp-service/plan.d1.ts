// The customer's running and upcoming plans, as the chat shows them. Only plans returned here may ever be acted on for that customer.
import { and, asc, eq, gt, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { NotFoundError, ValidationError, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { siteForPlanType } from "@/lib/brand";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import { carriersFor, customerPaused } from "@/lib/deliveries/calendar/pause";
import { listPauseDays } from "@/lib/deliveries/calendar/pause-lapse";
import { myActiveSubscriptions, myTiffinCounts } from "@/lib/deliveries/customer-deliveries.service.d1";
import { orderPaymentLocked } from "@/lib/orders/access.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { isWeeklyOption } from "@/lib/schedule/weekly";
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
export async function loadChatPlans(db: Db, userId: string, now = Date.now()): Promise<ChatPlan[]> {
  try {
    return await read(db, userId, now);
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

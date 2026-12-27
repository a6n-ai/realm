// The customer's running and upcoming plans, as the chat shows them. Only plans returned here may ever be acted on for that customer.
import { and, asc, eq, gt, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { NotFoundError, ValidationError, zonedDateIso } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { siteForPlanType } from "@/lib/brand";
import { myActiveSubscriptions, mySubscriptionWindows, myTiffinCounts } from "@/lib/deliveries/customer-deliveries.service.d1";
import { orderPaymentLocked } from "@/lib/orders/access.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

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
  const [windows, upcoming, frequencies] = await Promise.all([
    mySubscriptionWindows(db, userId, today),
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
      last: windows[id]?.last ?? null,
      next: next ? { date: next.date, cutoffAt: next.cutoffAt } : null,
      changes: sub.trial ? "trial" : website ? "website" : "ok",
      locked,
    };
  }));
  const key = (p: ChatPlan) => p.next?.date ?? "9999";
  return plans.sort((a, b) => key(a).localeCompare(key(b)) || a.orderId.localeCompare(b.orderId));
}

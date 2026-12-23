// The real StartDeps for a card-paid order that has to start: the pieces startPaidStripeOrder leaves to the delivery, calendar and
// notification services. Same rules as the PG start (start-paid-order.ts), read from D1.
import { utcIso } from "@foundry/commons/util/dates";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { frequencyStartDays } from "@/lib/dates/start-date";
import { orderToday } from "@/lib/dates/order-today";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { applyHolidays } from "@/lib/deliveries/calendar/holiday-apply";
import { stageDeliveries } from "@/lib/deliveries/calendar/materialize";
import { upcomingHolidays } from "@/lib/deliveries/holiday-dates.d1";
import { enqueueStaffNotification } from "@/lib/notifications/enqueue.d1";
import { assertStartable } from "@/lib/orders/order-window.d1";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { paidStartDate } from "@/lib/orders/paid-start";
import type { StartDeps } from "@/lib/orders/start-paid-order.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

async function fullOrder(db: Db, id: string) {
  const [row] = await db.select().from(s.orders).where(eq(s.orders.id, id)).limit(1);
  if (!row) throw new Error(`order ${id} not found`);
  return row;
}

async function categoryOf(db: Db, planId: string): Promise<string> {
  const [plan] = await db.select({ foodCategory: s.plans.foodCategory }).from(s.plans).where(eq(s.plans.id, planId)).limit(1);
  if (!plan) throw new Error(`plan ${planId} not found`);
  return plan.foodCategory;
}

export function startDepsD1(calendar: CalendarDeps, now: () => number = Date.now): StartDeps {
  return {
    foodCategory: (db, order) => categoryOf(db, order.planId),

    async startDateFor(db, order) {
      const o = await fullOrder(db, order.id);
      const settings = await getAppSettingsD1(db, now());
      const todayBase = orderToday(settings, await categoryOf(db, o.planId), now());
      const closed = new Set((await upcomingHolidays(db, o.organizationId, utcIso(todayBase))).keys());
      const [freq] = await db.select({ key: s.deliveryFrequencies.key, weekdays: s.deliveryFrequencies.weekdays }).from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, o.frequencyId)).limit(1);
      return paidStartDate({
        chosen: o.startDate,
        allowedStartDays: freq ? frequencyStartDays(freq) : [],
        trialSendDays: o.trialLength != null ? (o.trialWeekdays ?? []) : null,
        todayBase,
        closed,
      });
    },

    async assertStartable(db, order, startDate) {
      const o = await fullOrder(db, order.id);
      await assertStartable(db, { userId: o.userId, foodCategory: await categoryOf(db, o.planId), organizationId: o.organizationId, startDate, durationWeeks: o.durationWeeks, excludeOrderId: o.id, holiday: false });
    },

    // Idempotent: an order that already has rows gets none, and the order lock keeps two callers from both staging.
    async scheduleDeliveries(db, order) {
      await withOrderLock(order.id, async (still) => {
        const cal = await Calendar.load(db, order.id, now());
        if (!cal) throw new Error(`order ${order.id} not found`);
        if (await stageDeliveries(cal, calendar) === 0 && cal.deliveries.size) return;
        await applyHolidays(cal, calendar, null);
        await cal.commit(still);
      });
    },

    flag: (db, order, note) => enqueueStaffNotification(db, {
      organizationId: order.organizationId,
      title: "Card payment needs attention",
      body: `${note} · order ${order.deploymentId}`,
      href: `/dashboard/orders/${order.id}`,
      dedupeKey: `paid_not_started:${order.id}`,
    }),
  };
}

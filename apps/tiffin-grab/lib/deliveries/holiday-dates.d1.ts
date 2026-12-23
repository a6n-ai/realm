import { ValidationError } from "@foundry/commons";
import { and, eq, gte } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { humanDate } from "@/lib/deliveries/view";

export type HolidayDay = { id: string; date: string; name: string };

/** Holidays on or after `from` for one organization, keyed by ISO date. */
export async function upcomingHolidays(db: Db, organizationId: string | null, from: string): Promise<Map<string, HolidayDay>> {
  if (!organizationId) return new Map();
  const rows = await db.select({ id: s.holidays.id, date: s.holidays.date, name: s.holidays.name }).from(s.holidays)
    .where(and(eq(s.holidays.organizationId, organizationId), gte(s.holidays.date, from)));
  return new Map(rows.map((r) => [r.date, r]));
}

/** The holiday closing `date` for this order's organization, if any. */
export async function holidayForOrderDate(db: Db, orderId: string, date: string): Promise<HolidayDay | null> {
  const [row] = await db.select({ id: s.holidays.id, date: s.holidays.date, name: s.holidays.name }).from(s.holidays)
    .innerJoin(s.orders, eq(s.orders.organizationId, s.holidays.organizationId))
    .where(and(eq(s.orders.id, orderId), eq(s.holidays.date, date))).limit(1);
  return row ?? null;
}

/** A plan cannot start on a day its organization is closed. */
export async function assertStartNotHoliday(db: Db, organizationId: string | null, startDate: string): Promise<void> {
  const holiday = (await upcomingHolidays(db, organizationId, startDate)).get(startDate);
  if (holiday) throw new ValidationError(`We are closed on ${humanDate(startDate)} (${holiday.name}). Pick another start date`);
}

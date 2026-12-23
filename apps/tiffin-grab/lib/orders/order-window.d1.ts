import { parseIsoDateUtc, ValidationError } from "@foundry/commons";
import { utcIso } from "@foundry/commons/util/dates";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { humanDate } from "@/lib/deliveries/view";
import { RUNNING } from "./status";

/** A delivery row still holds its date: not cancelled, not merged away, and no make-up or holiday extra took its tiffin. */
const HOLDS_DAY = sql`(d.status <> 'cancelled' and d.merged_into_delivery_id is null
  and not exists (select 1 from deliveries mv where mv.makeup_for_delivery_id = d.id or mv.holiday_extra_for_delivery_id = d.id))`;

type OrderWindow = { id: string; startDate: string; durationWeeks: number };

/**
 * Exclusive end of the band each live order holds: the day after its last row that still holds a day, which can run past durationWeeks.
 * startDate + durationWeeks*7 only when it has no rows. One query for all orders, in chunks under D1's 100-parameter limit.
 */
export async function reservedEndDatesExclusive(db: Db, windows: OrderWindow[]): Promise<Map<string, Date>> {
  const last = new Map<string, string>();
  for (let i = 0; i < windows.length; i += 90) {
    const ids = windows.slice(i, i + 90).map((w) => w.id);
    const rows = await db.all<{ order_id: string; last: string }>(sql`
      select d.order_id, max(d.delivery_date) as last from deliveries d
      where d.order_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) and ${HOLDS_DAY} group by d.order_id`);
    for (const r of rows) last.set(r.order_id, r.last);
  }
  const ends = new Map<string, Date>();
  for (const w of windows) {
    const tail = last.get(w.id);
    const end = parseIsoDateUtc(tail ?? w.startDate);
    // The rows are the plan: one trimmed short frees its days, and the next plan may start the day after its last tiffin.
    end.setUTCDate(end.getUTCDate() + (tail ? 1 : w.durationWeeks * 7));
    ends.set(w.id, end);
  }
  return ends;
}

async function reservedBands(db: Db, userId: string, foodCategory: string, excludeOrderId?: string) {
  const live = await db.select({ id: s.orders.id, startDate: s.orders.startDate, durationWeeks: s.orders.durationWeeks })
    .from(s.orders).innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(eq(s.orders.userId, userId), eq(s.plans.foodCategory, foodCategory), sql`${s.orders.status} in (${sql.join(RUNNING.map((x) => sql`${x}`), sql`, `)})`, excludeOrderId == null ? undefined : ne(s.orders.id, excludeOrderId)));
  const ends = await reservedEndDatesExclusive(db, live);
  return live.map((o) => ({ start: parseIsoDateUtc(o.startDate), endExclusive: ends.get(o.id)! }));
}

/** First day a new plan may start; the start-date pickers' minimum, so it must stay the same rule assertNoPlanOverlap enforces. */
export async function earliestNewPlanStart(db: Db, userId: string, foodCategory: string, excludeOrderId?: string): Promise<string | null> {
  const bands = await reservedBands(db, userId, foodCategory, excludeOrderId);
  if (bands.length === 0) return null;
  return utcIso(bands.reduce((max, b) => (b.endExclusive > max ? b.endExclusive : max), bands[0]!.endExclusive));
}

/** Last day a still-running plan of this category holds a tiffin, or null when nothing runs. */
export async function lastRunningTiffinDate(db: Db, userId: string, foodCategory: string): Promise<string | null> {
  const [row] = await db.all<{ last: string | null }>(sql`
    select max(d.delivery_date) as last from deliveries d
    join orders o on o.id = d.order_id join plans p on p.id = o.plan_id
    where o.user_id = ${userId} and p.food_category = ${foodCategory}
      and o.status in (${sql.join(RUNNING.map((x) => sql`${x}`), sql`, `)}) and ${HOLDS_DAY}`);
  return row?.last ?? null;
}

async function assertNoPlanOverlap(db: Db, a: { userId: string; foodCategory: string; startDate: string; durationWeeks: number; excludeOrderId?: string }) {
  const start = parseIsoDateUtc(a.startDate);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + a.durationWeeks * 7);
  for (const b of await reservedBands(db, a.userId, a.foodCategory, a.excludeOrderId)) {
    if (start < b.endExclusive && b.start < end) {
      const lastDay = new Date(b.endExclusive);
      lastDay.setUTCDate(lastDay.getUTCDate() - 1);
      throw new ValidationError(`You already have a plan running through ${utcIso(lastDay)} — choose a start date on or after ${utcIso(b.endExclusive)}`);
    }
  }
}

/** A plan cannot start on a day its organization is closed. */
async function assertStartNotHoliday(db: Db, organizationId: string | null, startDate: string) {
  if (!organizationId) return;
  const [h] = await db.select({ name: s.holidays.name }).from(s.holidays).where(and(eq(s.holidays.organizationId, organizationId), eq(s.holidays.date, startDate))).limit(1);
  if (h) throw new ValidationError(`We are closed on ${humanDate(startDate)} (${h.name}). Pick another start date`);
}

/**
 * Whether a plan can occupy [startDate, startDate + durationWeeks*7): not on a declared holiday (unless already placed) and clear of the
 * customer's other plans in the category. Every path that starts or moves a plan runs this one check. A read, not a guard: the caller
 * holds the per-customer lease while it writes the order, or two checkouts both pass.
 */
export async function assertStartable(
  db: Db,
  a: { userId: string | null; foodCategory: string; organizationId: string | null; startDate: string; durationWeeks: number; excludeOrderId?: string; holiday?: boolean },
): Promise<void> {
  if (a.holiday !== false) await assertStartNotHoliday(db, a.organizationId, a.startDate);
  if (a.userId != null) await assertNoPlanOverlap(db, { userId: a.userId, foodCategory: a.foodCategory, startDate: a.startDate, durationWeeks: a.durationWeeks, excludeOrderId: a.excludeOrderId });
}

export type RunningPlan = {
  publicId: string;
  deploymentId: string;
  status: string;
  mealSize: string;
  startDate: string;
  /** Last day this plan holds: what a new plan must start after. */
  lastDay: string;
  /** Last scheduled delivery; can be earlier than lastDay (a held or paused row still holds its day). */
  lastDelivery: string | null;
  tiffinCount: number;
  organizationId: string | null;
  foodCategory: string;
};

/** The customer's running plans in one food category, with the last day each holds and its last scheduled delivery. */
export async function runningPlans(db: Db, userId: string, foodCategory: string): Promise<RunningPlan[]> {
  const live = await db
    .select({
      id: s.orders.id, publicId: s.orders.id, deploymentId: s.orders.deploymentId, status: s.orders.status,
      mealSize: s.mealSizes.name, startDate: s.orders.startDate, durationWeeks: s.orders.durationWeeks,
      tiffinCount: s.orders.tiffinCount, organizationId: s.orders.organizationId, foodCategory: s.plans.foodCategory,
    })
    .from(s.orders)
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(eq(s.orders.userId, userId), eq(s.plans.foodCategory, foodCategory), sql`${s.orders.status} in (${sql.join(RUNNING.map((x) => sql`${x}`), sql`, `)})`))
    .orderBy(s.orders.startDate);
  const ends = await reservedEndDatesExclusive(db, live);
  const lasts = live.length === 0 ? [] : await db.all<{ order_id: string; last: string }>(sql`
    select order_id, max(delivery_date) as last from deliveries
    where status = 'scheduled' and order_id in (select value from json_each(${JSON.stringify(live.map((o) => o.id))})) group by order_id`);
  const lastById = new Map(lasts.map((r) => [r.order_id, r.last]));
  return live.map(({ id, durationWeeks: _weeks, ...plan }) => {
    const lastDay = new Date(ends.get(id)!);
    lastDay.setUTCDate(lastDay.getUTCDate() - 1);
    return { ...plan, lastDay: utcIso(lastDay), lastDelivery: lastById.get(id) ?? null } as RunningPlan;
  });
}

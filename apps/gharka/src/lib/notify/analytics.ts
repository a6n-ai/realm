import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { addDays, startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";

const DAY = 86_400_000;
export const ANALYTICS_DAYS = 30;

export type Counts = { sent: number; suppressed: number; failed: number; pending: number };
export type EventCounts = Counts & { event: string };
export type DayCounts = { date: string; sent: number; other: number };

const zero = (): Counts => ({ sent: 0, suppressed: 0, failed: 0, pending: 0 });
const isStatus = (s: string): s is keyof Counts => s === "sent" || s === "suppressed" || s === "failed" || s === "pending";

/** What the kitchen's own emails did in the last 30 days, from the outbox. Days are the kitchen's, so "today" matches the clock on the wall. */
export async function emailAnalytics(db: CrmDb, org: string, now: number) {
  const rules = await createSettingsService(db, org, () => now).rules();
  const today = startWindow(new Date(now), rules).today;
  const first = addDays(today, -(ANALYTICS_DAYS - 1));
  const since = now - ANALYTICS_DAYS * DAY;

  const rows = await db.all<{ event: string; status: string; at: number }>(
    sql`SELECT event, status, created_at AS at FROM relay_outbox WHERE organization_id = ${org} AND created_at >= ${since}`,
  );

  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: rules.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const days = new Map<string, DayCounts>();
  for (let i = 0; i < ANALYTICS_DAYS; i++) {
    const date = toIso(addDays(first, i));
    days.set(date, { date, sent: 0, other: 0 });
  }
  const totals = zero();
  const events = new Map<string, EventCounts>();
  for (const r of rows) {
    if (!isStatus(r.status)) continue;
    totals[r.status] += 1;
    const e = events.get(r.event) ?? { event: r.event, ...zero() };
    e[r.status] += 1;
    events.set(r.event, e);
    const day = days.get(fmt.format(new Date(r.at)));
    if (day) day[r.status === "sent" ? "sent" : "other"] += 1;
  }

  const volume = (c: Counts) => c.sent + c.suppressed + c.failed + c.pending;
  return {
    totals,
    byEvent: [...events.values()].sort((a, b) => volume(b) - volume(a) || a.event.localeCompare(b.event)),
    days: [...days.values()],
  };
}

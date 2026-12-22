import { eq } from "drizzle-orm";
import { seedOrder } from "@/db/d1/spike/seed";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { CalendarDeps } from "../calendar/deps";

export const MOVE_LIMITS = { maxTiffinsPerTrip: APP_DEFAULTS.maxTiffinsPerTrip, moveWindowDays: APP_DEFAULTS.moveWindowDays };

export const MON_FRI = ["mon", "tue", "wed", "thu", "fri"] as const;

export const testDeps = (o: { weekly?: boolean; days?: readonly string[]; otherOn?: Record<string, string>; maxWeeks?: number | null; payments?: string[]; freqKey?: string; daysPerWeek?: number; otherEat?: string[]; moveLimits?: { maxTiffinsPerTrip: number; moveWindowDays: number }; limits?: { maxPauses: number | null; maxPauseDaysTotal: number | null; maxPauseStretchDays: number | null } } = {}): CalendarDeps => ({
  settings: async () => ({ baseCutoffHour: 17, cutoffChanges: [], timezone: "UTC", weekly: null }),
  planDays: async () => new Set(o.days ?? MON_FRI),
  isWeekly: async () => o.weekly ?? false,
  freq: async () => ({ key: o.freqKey ?? "5_day", daysPerWeek: o.daysPerWeek ?? 5, weekdays: [...(o.days ?? MON_FRI)] as never }),
  mealSize: async () => ({ allowedDays: null, servesWeekends: true }),
  otherPlans: async () => ({ onTrip: (d) => o.otherOn?.[d] ?? null, onEat: (d) => o.otherEat?.includes(d) ?? false }),
  pauseLimits: async () => o.limits ?? { maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null },
  paymentStatuses: async () => o.payments ?? ["paid"],
  moveEnv: async () => ({ maxWeeksPerDelivery: o.maxWeeks ?? null, ...(o.moveLimits ?? MOVE_LIMITS), listedDishes: async () => null }),
});

type Seed = { date: string; covers?: string[] | null; status?: "scheduled" | "paused" | "skipped" | "cancelled"; units?: number; cutoffAt?: number; makeupFor?: string };

export async function seedRows(db: Db, rows: Seed[], cutoffAt = Date.UTC(2029, 11, 20)) {
  const { order, org } = await seedOrder(db, "active");
  const made = await db.insert(s.deliveries).values(rows.map((r) => ({
    orderId: order.id, organizationId: order.organizationId, deliveryDate: r.date, status: r.status ?? "scheduled", cutoffAt: r.cutoffAt ?? cutoffAt,
    coversDates: r.covers === undefined ? [r.date] : r.covers, tiffinUnits: r.units ?? 1,
  })) as never).returning();
  return { order, org, rows: made };
}

/** Mon [7,8], Wed [9,10], Fri [11,12,13] of Jan 2030, carrying 2, 2 and 3 tiffins. */
export async function seedTrips(db: Db) {
  const { order, org, rows } = await seedRows(db, [
    { date: "2030-01-07", covers: ["2030-01-07", "2030-01-08"], units: 2 },
    { date: "2030-01-09", covers: ["2030-01-09", "2030-01-10"], units: 2 },
    { date: "2030-01-11", covers: ["2030-01-11", "2030-01-12", "2030-01-13"], units: 3 },
  ]);
  const at = (d: string) => rows.find((r) => r.deliveryDate === d)!;
  return { order, org, mon: at("2030-01-07"), wed: at("2030-01-09"), fri: at("2030-01-11") };
}

export const trimTo = (db: Db, id: string, covers: string[]) => db.update(s.deliveries).set({ coversDates: covers, tiffinUnits: covers.length }).where(eq(s.deliveries.id, id));
export const NOW_2029 = Date.UTC(2029, 11, 1);

export async function seedHoliday(db: Db, organizationId: string, date: string, name = "Closed") {
  const [h] = await db.insert(s.holidays).values({ organizationId, date, name } as never).returning();
  return h!;
}

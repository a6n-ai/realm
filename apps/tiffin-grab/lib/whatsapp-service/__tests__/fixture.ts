import { seedOrder } from "@/db/d1/spike/seed";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

/** Sunday 6 Jan 2030, noon UTC. */
export const NOW = Date.UTC(2030, 0, 6, 12);
export const TODAY = "2030-01-06";

let n = 0;

type Day = { date: string; status?: "scheduled" | "paused" | "skipped" | "cancelled"; cutoffAt?: number; units?: number; covers?: string[] };

export async function seedDays(db: Db, order: { id: string; organizationId: string | null }, days: Day[]) {
  // D1 takes 100 values per statement.
  for (let i = 0; i < days.length; i += 8) await db.insert(s.deliveries).values(days.slice(i, i + 8).map((d) => ({
    orderId: order.id, organizationId: order.organizationId, deliveryDate: d.date, status: d.status ?? "scheduled",
    // The evening before.
    cutoffAt: d.cutoffAt ?? Date.parse(d.date) - 6 * 3_600_000, tiffinUnits: d.units ?? d.covers?.length ?? 1, coversDates: d.covers ?? [d.date],
  })) as never);
}

export async function seedPlan(db: Db, days: Day[], name = "Asha Rao") {
  const seeded = await seedOrder(db, "active");
  await db.update(s.users).set({ name });
  await seedDays(db, seeded.order, days);
  return { order: seeded.order, userId: seeded.user.id };
}

/** Another running plan of the same customer. */
export async function secondPlan(db: Db, order: Awaited<ReturnType<typeof seedOrder>>["order"], days: Day[]) {
  const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = order as Record<string, unknown>;
  const [made] = await db.insert(s.orders).values({ ...copy, deploymentId: `second-${++n}-${Date.now()}` } as never).returning();
  await seedDays(db, made!, days);
  return made!;
}

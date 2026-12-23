import type { Db } from "./flows";
import * as schema from "../schema/index";

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

export async function seedOrder(db: Db, status: "pending" | "active" | "cancelled" | "completed" = "pending") {
  const k = tag();
  const [org] = await db.insert(schema.organization).values({ name: `Org ${k}`, clientCode: `c${k}` } as never).returning();
  const [user] = await db.insert(schema.users).values({ email: `u${k}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  const [plan] = await db.insert(schema.plans).values({ key: `p${k}`, name: "Plan" } as never).returning();
  const [size] = await db.insert(schema.mealSizes).values({ key: `s${k}`, name: "Size", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
  const [freq] = await db.insert(schema.deliveryFrequencies).values({ key: `f${k}`, name: "Freq", daysPerWeek: 5 } as never).returning();
  const [order] = await db
    .insert(schema.orders)
    .values({
      userId: user!.id, organizationId: org!.id, planId: plan!.id, mealSizeId: size!.id, frequencyId: freq!.id, status,
      durationWeeks: 4, startDate: "2026-12-21", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `D-${k}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
    } as never)
    .returning();
  return { order: order!, org: org!, user: user! };
}

export function datesFor(order: { id: string; organizationId: string | null }, count: number) {
  const start = Date.UTC(2026, 11, 21);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return { orderId: order.id, organizationId: order.organizationId, deliveryDate: d, cutoffAt: start + i * 86_400_000 - 3_600_000, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2" };
  });
}

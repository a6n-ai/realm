import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { popularMealSizesByPlan } from "../popular-meal-sizes.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgA: string;
let orgB: string;
let size1: string;
let size2: string;
let sizeTrial: string;

async function place(orgId: string, planId: string, mealSizeId: string, createdAt: number) {
  const { order } = await seedOrder(h.db, "active");
  await h.db
    .update(s.orders)
    .set({ organizationId: orgId, planId, mealSizeId, createdAt } as never)
    .where(eq(s.orders.id, order.id));
}

beforeAll(async () => {
  h = await openD1();
  const [oa, ob] = await h.db.insert(s.organization).values([{ name: "A", clientCode: "OA" }, { name: "B", clientCode: "OB" }] as never).returning();
  orgA = oa!.id;
  orgB = ob!.id;
  const [plan] = await h.db.insert(s.plans).values({ key: "veg", name: "Veg" } as never).returning();
  const [m1, m2, mt] = await h.db
    .insert(s.mealSizes)
    .values([
      { key: "regular", name: "Regular", planId: plan!.id, tier: "medium", kcalMin: 500, kcalMax: 700, basePrice: "12.00" },
      { key: "large", name: "Large", planId: plan!.id, tier: "premium", kcalMin: 700, kcalMax: 900, basePrice: "15.00" },
      { key: "trial1", name: "Trial", planId: plan!.id, tier: "budget", kcalMin: 400, kcalMax: 500, basePrice: "10.00", trial: true },
    ] as never)
    .returning();
  size1 = m1!.id;
  size2 = m2!.id;
  sizeTrial = mt!.id;

  const now = Date.now();
  const old = now - 120 * 86_400_000;
  // 2 old orders for size2 in orgA, 1 recent order for size1 in orgA, 3 orders for size2 in orgB, 2 trial in orgA.
  await place(orgA, plan!.id, size1, now - 1000);
  await place(orgA, plan!.id, size2, old);
  await place(orgA, plan!.id, size2, old + 100);
  await place(orgA, plan!.id, sizeTrial, now);
  await place(orgB, plan!.id, size2, now);
  await place(orgB, plan!.id, size2, now);
  await place(orgB, plan!.id, size2, now);
});

afterAll(async () => {
  await h.close();
});

describe("popular-meal-sizes.service.d1", () => {
  it("ranks recent 90d ahead of all-time fallback, skips trials, and scopes by visible", async () => {
    const a = await popularMealSizesByPlan(h.db, [orgA], orgA, 2);
    expect(a.veg).toEqual([size1, size2]);

    const all = await popularMealSizesByPlan(h.db, "all", null, 2);
    expect(all.veg).toEqual([size2, size1]);

    expect(await popularMealSizesByPlan(h.db, [orgA], orgB, 2)).toEqual({});
    expect(await popularMealSizesByPlan(h.db, [], null, 2)).toEqual({});
  });
});

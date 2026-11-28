import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray, like } from "drizzle-orm";
import { db } from "@/db/client";
import { orders, plans, users } from "@/db/schema";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { customerFoodCategory, customerModes } from "../customer-modes";

const PREFIX = "cmodes";
const DEPLOYMENTS = ["SUB-CMD001", "SUB-CMD002", "SUB-CMD003", "SUB-CMD004"];
const HEALTH_PLAN_KEY = "cmodes-healthy";
const JAIN_PLAN_KEY = "cmodes-jain";

async function reset() {
  await db.delete(orders).where(inArray(orders.deploymentId, DEPLOYMENTS));
  await db.delete(plans).where(inArray(plans.key, [HEALTH_PLAN_KEY, JAIN_PLAN_KEY]));
  await db.delete(users).where(like(users.email, `${PREFIX}%@test.invalid`));
}

describe("customerModes", () => {
  let userId: bigint;
  let base: Omit<typeof orders.$inferInsert, "deploymentId" | "status" | "planId">;
  let vegId: bigint;
  let healthId: bigint;

  beforeEach(async () => {
    await reset();
    const snap = await loadCatalogSnapshot();
    const [u] = await db.insert(users).values({ email: `${PREFIX}${Math.random().toString(36).slice(2)}@test.invalid`, phone: "+16475557030", role: "user" }).returning();
    userId = u.id;
    const veg = snap.plans.find((p) => p.key === "veg")!;
    vegId = veg.id;
    const [vegRow] = await db.select().from(plans).where(eq(plans.id, veg.id));
    const { id: _id, publicId: _pid, ...rest } = vegRow;
    [{ id: healthId }] = await db.insert(plans).values({ ...rest, key: HEALTH_PLAN_KEY, planType: "healthy", foodCategory: "healthy" }).returning({ id: plans.id });
    base = {
      userId, mealSizeId: snap.mealSizes[0].id, frequencyId: snap.frequencies.find((f) => f.key === "5_day")!.id,
      persons: 1, mealSlots: ["lunch"], categoryCounts: { sabzi: 1 }, durationWeeks: 1, startDate: "2999-01-04",
      tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00",
      fullName: "Modes Tester", addressLine: "1 Bay St", city: "Oakville", postalCode: "L6H 1A1",
    };
  });
  afterAll(reset);

  it.each(["pending", "waitlisted", "active", "paused"] as const)("counts a %s order", async (status) => {
    await db.insert(orders).values({ ...base, planId: healthId, status, deploymentId: DEPLOYMENTS[0] });
    expect(await customerModes(userId)).toEqual(["healthy"]);
  });

  it("does not count a cancelled order, and de-duplicates per template", async () => {
    await db.insert(orders).values([
      { ...base, planId: healthId, status: "cancelled", deploymentId: DEPLOYMENTS[0] },
      { ...base, planId: vegId, status: "active", deploymentId: DEPLOYMENTS[1] },
      { ...base, planId: vegId, status: "pending", deploymentId: DEPLOYMENTS[2] },
    ]);
    expect(await customerModes(userId)).toEqual(["tiffin"]);
  });

  it("resolves the customer's own category within the mode, not the template", async () => {
    const [vegRow] = await db.select().from(plans).where(eq(plans.id, vegId));
    const { id: _id, publicId: _pid, ...rest } = vegRow;
    const [{ id: jainId }] = await db.insert(plans).values({ ...rest, key: JAIN_PLAN_KEY, planType: "tiffin", foodCategory: "jain" }).returning({ id: plans.id });
    await db.insert(orders).values({ ...base, planId: jainId, status: "active", deploymentId: DEPLOYMENTS[0] });
    expect(await customerFoodCategory(userId, "tiffin")).toBe("jain");
    expect(await customerFoodCategory(userId, "healthy")).toBe("healthy");
  });
});

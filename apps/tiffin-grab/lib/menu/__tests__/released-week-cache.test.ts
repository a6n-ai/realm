import { afterAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { menuWeeks } = await import("@/db/schema");
const { menuService } = await import("../menu.service");

const WEEK = "2099-09-07";
const HEALTH_WEEK = "2099-09-06";

describe("released week cache", () => {
  afterAll(async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
  });

  it("serves a week released after an earlier miss at once", async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
    const w = await menuService.upsertWeek({ weekStart: WEEK, planType: "tiffin" });
    expect(await menuService.getReleasedWeek(WEEK, "tiffin")).toBeNull();
    await menuService.markReady(w.publicId);
    await menuService.release(w.publicId);
    expect((await menuService.getReleasedWeek(WEEK, "tiffin"))?.publicId).toBe(w.publicId);
  });

  it("keeps the Indian and Health weeks apart, even for one week start", async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
    const indian = await menuService.upsertWeek({ weekStart: WEEK, planType: "tiffin" });
    const health = await menuService.upsertWeek({ weekStart: HEALTH_WEEK, planType: "healthy" });
    for (const w of [indian, health]) {
      await menuService.markReady(w.publicId);
      await menuService.release(w.publicId);
    }
    expect((await menuService.getReleasedWeek(WEEK, "tiffin"))?.publicId).toBe(indian.publicId);
    expect((await menuService.getReleasedWeek(HEALTH_WEEK, "healthy"))?.publicId).toBe(health.publicId);
    expect(await menuService.getReleasedWeek(WEEK, "healthy")).toBeNull();
    expect(await menuService.getReleasedWeek(HEALTH_WEEK, "tiffin")).toBeNull();
    // One date, both categories: the unique index is (week_start, plan_type).
    await db.insert(menuWeeks).values({ weekStart: WEEK, planType: "healthy", orderCutoff: 1 });
    expect(await db.select().from(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK]))).toHaveLength(2);
  });

  it("starts Health weeks on a Sunday", async () => {
    await expect(menuService.upsertWeek({ weekStart: WEEK, planType: "healthy" })).rejects.toThrow("Sunday");
  });
});

import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { menuWeeks } = await import("@/db/schema");
const { menuService } = await import("../menu.service");
const { foodCategoryService } = await import("@/lib/catalog/catalog.service");
const { foodCategories } = await import("@/db/schema");

const WEEK = "2099-09-07";
const HEALTH_WEEK = "2099-09-14";

describe("released week cache", () => {
  afterAll(async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
  });

  it("serves a week released after an earlier miss at once", async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
    const w = await menuService.upsertWeek({ weekStart: WEEK, foodCategory: "tiffin" });
    expect(await menuService.getReleasedWeek(WEEK, "tiffin")).toBeNull();
    await menuService.markReady(w.publicId);
    await menuService.release(w.publicId);
    expect((await menuService.getReleasedWeek(WEEK, "tiffin"))?.publicId).toBe(w.publicId);
  });

  it("keeps the Indian and Health weeks apart, even for one week start", async () => {
    await db.delete(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK, HEALTH_WEEK]));
    const indian = await menuService.upsertWeek({ weekStart: WEEK, foodCategory: "tiffin" });
    const health = await menuService.upsertWeek({ weekStart: HEALTH_WEEK, foodCategory: "healthy" });
    for (const w of [indian, health]) {
      await menuService.markReady(w.publicId);
      await menuService.release(w.publicId);
    }
    expect((await menuService.getReleasedWeek(WEEK, "tiffin"))?.publicId).toBe(indian.publicId);
    expect((await menuService.getReleasedWeek(HEALTH_WEEK, "healthy"))?.publicId).toBe(health.publicId);
    expect(await menuService.getReleasedWeek(WEEK, "healthy")).toBeNull();
    expect(await menuService.getReleasedWeek(HEALTH_WEEK, "tiffin")).toBeNull();
    // One date, both categories: the unique index is (week_start, food_category).
    await db.insert(menuWeeks).values({ weekStart: WEEK, foodCategory: "healthy", orderCutoff: 1 });
    expect(await db.select().from(menuWeeks).where(inArray(menuWeeks.weekStart, [WEEK]))).toHaveLength(2);
  });

  it("starts Health weeks on a Monday", async () => {
    await expect(menuService.upsertWeek({ weekStart: "2099-09-06", foodCategory: "healthy" })).rejects.toThrow("Weeks start on a Monday");
  });
});

describe("a staff-made category with an Indian template", () => {
  const JAIN_WEEK = "2099-10-05";

  afterAll(async () => {
    await db.delete(menuWeeks).where(eq(menuWeeks.weekStart, JAIN_WEEK));
    await db.delete(foodCategories).where(eq(foodCategories.key, "zz-jain"));
  });

  it("shares a week_start with Indian, keeps its released week apart, and starts on a Monday", async () => {
    await db.delete(menuWeeks).where(eq(menuWeeks.weekStart, JAIN_WEEK));
    await foodCategoryService.create({ key: "zz-jain", name: "Jain", template: "tiffin" });
    const indian = await menuService.upsertWeek({ weekStart: JAIN_WEEK, foodCategory: "tiffin" });
    const jain = await menuService.upsertWeek({ weekStart: JAIN_WEEK, foodCategory: "zz-jain" });
    expect(jain.publicId).not.toBe(indian.publicId);
    await menuService.markReady(jain.publicId);
    await menuService.release(jain.publicId);
    expect((await menuService.getReleasedWeek(JAIN_WEEK, "zz-jain"))?.publicId).toBe(jain.publicId);
    expect(await menuService.getReleasedWeek(JAIN_WEEK, "tiffin")).toBeNull();
    await expect(menuService.upsertWeek({ weekStart: "2099-10-04", foodCategory: "zz-jain" })).rejects.toThrow("Monday");
    await expect(menuService.upsertWeek({ weekStart: JAIN_WEEK, foodCategory: "nope" })).rejects.toThrow("food category");
  });
});

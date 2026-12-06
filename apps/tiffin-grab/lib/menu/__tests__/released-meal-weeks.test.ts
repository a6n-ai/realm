// @vitest-db (reaches Postgres only through dynamic imports, which the config scan misses)
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysIso } from "@foundry/commons/util/dates";
import { and, eq } from "drizzle-orm";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { dishes, menuWeeks } = await import("@/db/schema");
const { releasedMealWeeks } = await import("../released-meal-weeks");
const { FX, releaseHealthWeek, resetQuantity, seedHealth, startSunday } = await import("./quantity-fixtures");

describe("releasedMealWeeks", () => {
  beforeEach(resetQuantity);
  afterAll(resetQuantity);

  it("lists the released Health week with its dishes in menu order", async () => {
    const h = await seedHealth();
    await releaseHealthWeek(startSunday(), h.dishIds);
    const publicIds = new Map((await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes)).map((d) => [d.id, d.publicId]));
    const weeks = await releasedMealWeeks("healthy", startSunday());
    expect(weeks).toHaveLength(1);
    expect(weeks[0]!.weekStart).toBe(startSunday());
    expect(weeks[0]!.dishes.map((d) => d.publicId)).toEqual(h.dishIds.map((id) => publicIds.get(id)));
    expect(weeks[0]!.dishes.every((d) => d.planKey === FX.plan)).toBe(true);
  });

  it("leaves out a draft week and a released week of another category", async () => {
    const h = await seedHealth();
    await releaseHealthWeek(startSunday(), h.dishIds);
    const other = addDaysIso(startSunday(), 14);
    await db.insert(menuWeeks).values({ weekStart: addDaysIso(startSunday(), 7), foodCategory: "healthy", status: "draft", orderCutoff: Date.now() });
    await db.insert(menuWeeks).values({ weekStart: other, foodCategory: "tiffin", status: "released", orderCutoff: Date.now() });
    try {
      expect((await releasedMealWeeks("healthy", startSunday())).map((w) => w.weekStart)).toEqual([startSunday()]);
    } finally {
      await db.delete(menuWeeks).where(and(eq(menuWeeks.foodCategory, "tiffin"), eq(menuWeeks.weekStart, other)));
    }
  });

  it("starts at the week of the given date", async () => {
    const h = await seedHealth();
    await releaseHealthWeek(startSunday(), h.dishIds);
    expect(await releasedMealWeeks("healthy", addDaysIso(startSunday(), 7))).toEqual([]);
    expect((await releasedMealWeeks("healthy", addDaysIso(startSunday(), 3))).map((w) => w.weekStart)).toEqual([startSunday()]);
  });
});

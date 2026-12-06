// @vitest-db
import { afterAll, describe, expect, it, vi } from "vitest";
import { like } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveryFrequencies, discounts, mealSizes } from "@/db/schema";
import { RESOURCES } from "@/lib/catalog/resource-config";

const s = RESOURCES.discounts.schema;
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
const { discountService } = await import("../catalog.service");

const base = { name: "Early bird", kind: "duration", percent: "5", foodCategory: "tiffin" };

describe("discounts resource", () => {
  it("is keyed and index-listed as its own entry", () => {
    expect(RESOURCES.discounts.keyed).toBe(true);
  });
  it("parses a minimal row; blank key/target/dates become undefined/null", () => {
    const out = s.parse({ ...base, key: "", targetId: "", startsAt: "", endsAt: "", minWeeks: "" }) as Record<string, unknown>;
    expect(out.key).toBeUndefined();
    expect(out.targetId).toBeNull();
    expect(out.startsAt).toBeNull();
    expect(out.minWeeks).toBeNull();
    expect(out.percent).toBe("5.00");
  });
  it("treats the 'all' sentinel as no target", () => {
    expect((s.parse({ ...base, targetId: "all" }) as { targetId: unknown }).targetId).toBeNull();
  });
  it.each(["-1", "100.5", "abc", ""])("rejects percent %s", (percent) => {
    expect(() => s.parse({ ...base, percent })).toThrow();
  });
  it.each(["0", "100"])("accepts percent bound %s", (percent) => {
    expect(() => s.parse({ ...base, percent })).not.toThrow();
  });
  it("rejects unknown kind and bad dates", () => {
    expect(() => s.parse({ ...base, kind: "coupon" })).toThrow();
    expect(() => s.parse({ ...base, startsAt: "05/01/2026" })).toThrow();
  });
  it("rejects a non-slug key and non-positive minWeeks", () => {
    expect(() => s.parse({ ...base, key: "Bad Key" })).toThrow();
    expect(() => s.parse({ ...base, minWeeks: "0" })).toThrow();
  });
});

describe("discount service by food category", () => {
  const PFX = "zz_disc";
  afterAll(async () => {
    await db.delete(discounts).where(like(discounts.key, `${PFX}%`));
  });
  const row = (name: string, over: Record<string, unknown> = {}) => ({ name: `${PFX} ${name}`, kind: "duration", percent: "5", foodCategory: "tiffin", ...over });
  const tiffinOption = async () => (await db.select({ publicId: deliveryFrequencies.publicId }).from(deliveryFrequencies).limit(1))[0]!.publicId;

  it("refuses an unknown food category", async () => {
    await expect(discountService.create(row("unknown", { foodCategory: "nope" }))).rejects.toThrow("Pick a food category");
  });
  it("refuses a delivery option of another food category", async () => {
    await expect(discountService.create(row("opt", { kind: "delivery", foodCategory: "healthy", targetId: await tiffinOption() }))).rejects.toThrow("That delivery option belongs to another food category");
  });
  it("refuses a meal size whose plan is in another food category", async () => {
    const [size] = await db.select({ publicId: mealSizes.publicId }).from(mealSizes).limit(1);
    await expect(discountService.create(row("size", { kind: "meal_size", foodCategory: "healthy", targetId: size!.publicId }))).rejects.toThrow("That meal size belongs to another food category");
  });
  it("refuses a minimum plan size on a kind that has none", async () => {
    await expect(discountService.create(row("kind", { kind: "meal_size", minTiffins: 20 }))).rejects.toThrow("Only delivery and plan-length discounts use a minimum plan size");
  });
  it("refuses eating days in a quantity category", async () => {
    await expect(discountService.create(row("eat", { kind: "delivery", foodCategory: "healthy", minEatingDays: 3 }))).rejects.toThrow("Meal plans have no eating days");
  });
  it("refuses both eating days and plan size on one row", async () => {
    await expect(discountService.create(row("both", { kind: "delivery", minEatingDays: 3, minTiffins: 20 }))).rejects.toThrow("Use a minimum of eating days or of plan size, not both");
  });
  it("refuses a plan-size minimum in a days category, since checkout never counts it", async () => {
    await expect(discountService.create(row("days-tier", { minTiffins: 40 }))).rejects.toThrow("Plan-size minimums are for meal categories");
    const saved = await discountService.create(row("move", { foodCategory: "healthy", minTiffins: 40 }));
    await expect(discountService.update(saved.publicId, { foodCategory: "tiffin" })).rejects.toThrow("Plan-size minimums are for meal categories");
  });
  it("saves a healthy meal tier on a duration row", async () => {
    const saved = await discountService.create(row("tier", { foodCategory: "healthy", minTiffins: 40, percent: "6" }));
    const [stored] = await db.select().from(discounts).where(like(discounts.key, `${PFX}_tier%`));
    expect(stored).toMatchObject({ minTiffins: 40, foodCategory: "healthy" });
    expect(saved).toBeTruthy();
  });
  it("a patch without foodCategory checks the target against the stored category", async () => {
    const saved = await discountService.create(row("patch", { foodCategory: "healthy" }));
    await expect(discountService.update(saved.publicId, { kind: "delivery", targetId: await tiffinOption() })).rejects.toThrow("That delivery option belongs to another food category");
  });
});

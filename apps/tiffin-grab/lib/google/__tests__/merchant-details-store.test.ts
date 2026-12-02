// @vitest-db
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { mealSizes } from "@/db/schema";
import { loadDetails, loadImages, saveDetails, saveImage } from "../merchant/details-store";

let key: string;
let original: Record<string, unknown>;
const row = async () => (await db.select({ metadata: mealSizes.metadata }).from(mealSizes).where(eq(mealSizes.key, key)))[0]!.metadata;

beforeAll(async () => {
  const [first] = await db.select({ key: mealSizes.key, metadata: mealSizes.metadata }).from(mealSizes).where(eq(mealSizes.custom, false)).limit(1);
  if (!first) throw new Error("The test database has no meal size");
  key = first.key;
  original = first.metadata;
});
afterAll(async () => {
  await db.update(mealSizes).set({ metadata: original }).where(eq(mealSizes.key, key));
});

describe("meal size listing details", () => {
  it("saves under the google key and reads back by meal size key", async () => {
    await saveDetails(key, { title: "My title", brand: "Tiffin Grab" });
    expect((await loadDetails())[key]).toEqual({ title: "My title", brand: "Tiffin Grab" });
  });

  it("leaves the other metadata keys alone", async () => {
    await db.update(mealSizes).set({ metadata: { other: { a: 1 } } }).where(eq(mealSizes.key, key));
    await saveDetails(key, { title: "T" });
    expect(await row()).toEqual({ other: { a: 1 }, google: { title: "T" } });
  });

  it("clears the google key when nothing is left to change", async () => {
    await saveDetails(key, { title: "T" });
    await saveDetails(key, {});
    expect(await row()).not.toHaveProperty("google");
    expect((await loadDetails())[key]).toBeUndefined();
  });

  it("says when the meal size does not exist", async () => {
    await expect(saveDetails("no_such_size", { title: "T" })).resolves.toBe(false);
  });

  it("ignores stored junk instead of failing the sync", async () => {
    await db.update(mealSizes).set({ metadata: { google: { title: 42 } } }).where(eq(mealSizes.key, key));
    await expect(loadDetails()).resolves.not.toHaveProperty(key);
  });

  it("keeps the size's image on the size, apart from the listing details", async () => {
    await saveDetails(key, { title: "T" });
    await saveImage(key, "/api/files/public/merchant/x/x.webp");
    expect((await loadImages())[key]).toBe("/api/files/public/merchant/x/x.webp");
    expect(await row()).toEqual({ google: { title: "T" }, image: "/api/files/public/merchant/x/x.webp" });
  });

  it("removes the image without touching the rest", async () => {
    await saveDetails(key, { title: "T" });
    await saveImage(key, "/api/files/public/merchant/x/x.webp");
    await saveImage(key, null);
    expect(await row()).toEqual({ google: { title: "T" } });
    expect((await loadImages())[key]).toBeUndefined();
  });

  it("ignores an image value that is not text", async () => {
    await db.update(mealSizes).set({ metadata: { image: 42 } }).where(eq(mealSizes.key, key));
    expect((await loadImages())[key]).toBeUndefined();
  });
});

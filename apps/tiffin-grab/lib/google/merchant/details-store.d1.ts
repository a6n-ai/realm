import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { detailsSchema, type ListingDetails } from "./details";

const sizeMetadata = (db: Db) => db.select({ key: s.mealSizes.key, metadata: s.mealSizes.metadata }).from(s.mealSizes).where(eq(s.mealSizes.custom, false));

/** The saved listing attributes, by meal size key. Read from the table each time, so a sync never sees a cached edit. */
export async function loadDetailsD1(db: Db): Promise<Record<string, ListingDetails>> {
  const out: Record<string, ListingDetails> = {};
  for (const { key, metadata } of await sizeMetadata(db)) {
    // A bad value must not stop the daily sync: that size just keeps its defaults.
    const parsed = detailsSchema.safeParse(metadata?.google);
    if (parsed.success && Object.keys(parsed.data).length > 0) out[key] = parsed.data;
  }
  return out;
}

export async function loadImagesD1(db: Db): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const { key, metadata } of await sizeMetadata(db)) {
    const image = metadata?.image;
    if (typeof image === "string" && image) out[key] = image;
  }
  return out;
}

/** Saves (or, with null, removes) a meal size's photo under `metadata.image`; other metadata is untouched. */
export async function saveImageD1(db: Db, mealKey: string, url: string | null): Promise<boolean> {
  const next = url === null ? sql`json_remove(${s.mealSizes.metadata}, '$.image')` : sql`json_set(${s.mealSizes.metadata}, '$.image', ${url})`;
  const rows = await db.update(s.mealSizes).set({ metadata: next } as never).where(eq(s.mealSizes.key, mealKey)).returning({ id: s.mealSizes.id });
  return rows.length > 0;
}

/** Saves one size's attributes under `metadata.google` (other keys are untouched); an empty object clears it. False when there is no such size. */
export async function saveDetailsD1(db: Db, mealKey: string, details: ListingDetails): Promise<boolean> {
  const next = Object.keys(details).length > 0 ? sql`json_set(${s.mealSizes.metadata}, '$.google', json(${JSON.stringify(details)}))` : sql`json_remove(${s.mealSizes.metadata}, '$.google')`;
  const rows = await db.update(s.mealSizes).set({ metadata: next } as never).where(eq(s.mealSizes.key, mealKey)).returning({ id: s.mealSizes.id });
  return rows.length > 0;
}

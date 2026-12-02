import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { mealSizes } from "@/db/schema";
import { detailsSchema, type ListingDetails } from "./details";

/** The saved listing attributes, by meal size key. Read from the table each time, so a sync never sees a cached edit. */
export async function loadDetails(): Promise<Record<string, ListingDetails>> {
  const rows = await db.select({ key: mealSizes.key, metadata: mealSizes.metadata }).from(mealSizes).where(eq(mealSizes.custom, false));
  const out: Record<string, ListingDetails> = {};
  for (const { key, metadata } of rows) {
    // A bad value must not stop the daily sync: that size just keeps its defaults.
    const parsed = detailsSchema.safeParse(metadata?.google);
    if (parsed.success && Object.keys(parsed.data).length > 0) out[key] = parsed.data;
  }
  return out;
}

/** Saves one size's attributes under `metadata.google` (other keys are untouched); an empty object clears it. False when there is no such size. */
export async function saveDetails(mealKey: string, details: ListingDetails): Promise<boolean> {
  const next = Object.keys(details).length > 0 ? sql`jsonb_set(${mealSizes.metadata}, '{google}', ${JSON.stringify(details)}::jsonb)` : sql`${mealSizes.metadata} - 'google'`;
  const rows = await db.update(mealSizes).set({ metadata: next }).where(eq(mealSizes.key, mealKey)).returning({ id: mealSizes.id });
  return rows.length > 0;
}

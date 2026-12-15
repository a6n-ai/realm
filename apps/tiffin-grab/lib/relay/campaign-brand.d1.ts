import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

/** The sender brand a campaign holds now (null is TiffinGrab), or null when no such campaign exists. */
export async function campaignBrand(db: Db, id: string): Promise<{ brand: string | null } | null> {
  const [row] = await db.select({ brand: s.campaign.brand }).from(s.campaign).where(eq(s.campaign.id, id)).limit(1);
  return row ? { brand: row.brand ?? null } : null;
}

import type { Db } from "@/db/d1/client";

/**
 * Campaigns are owned by Relay on D1 — there is no local `campaign` table, and the D1 twin never
 * calls network APIs. Kept as a typed signature stub returning null.
 */
export async function campaignBrand(_db: Db, _publicId: string): Promise<{ brand: string | null } | null> {
  return null;
}

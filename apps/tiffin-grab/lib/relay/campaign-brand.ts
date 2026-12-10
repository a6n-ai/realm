import { eq } from "drizzle-orm";
import { campaignBrandColumn } from "@relay/engine";
import { db } from "@/db/client";
import { campaign, campaignTables } from "@/db/schema";

/** The sender brand a campaign holds now (null is TiffinGrab), or null when no such campaign exists. */
export async function campaignBrand(publicId: string): Promise<{ brand: string | null } | null> {
  const [row] = await db
    .select({ brand: campaignBrandColumn(campaignTables)! })
    .from(campaign)
    .where(eq(campaign.publicId, publicId))
    .limit(1);
  return row ? { brand: row.brand ?? null } : null;
}

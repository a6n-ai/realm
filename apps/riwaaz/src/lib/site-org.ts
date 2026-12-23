import { sql } from "drizzle-orm";
import type { CrmDb } from "../db/client";

// The public site and the staff app serve one shop.
const SITE_ORG = "riwaaz";

export async function siteOrgId(db: CrmDb): Promise<string | null> {
  const [org] = await db.all<{ id: string }>(sql`SELECT id FROM organizations WHERE slug = ${SITE_ORG} LIMIT 1`);
  return org?.id ?? null;
}

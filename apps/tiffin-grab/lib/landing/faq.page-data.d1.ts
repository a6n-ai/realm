import type { Db } from "@/db/d1/client";
import { loadFaqGroupsD1 } from "@/lib/landing/faq-data.d1";
import type { PublicSite } from "@/lib/landing/public-shell.page-data.d1";
import { healthOrigin, publicOrigin } from "@/lib/routing/apex";

/** The FAQ page of either site; null is no page (HealthGrab has none until a question is saved). */
export async function faqPageDataD1(db: Db, site: PublicSite, orgId: string | null) {
  const health = site === "health";
  const groups = await loadFaqGroupsD1(db, orgId, health ? "healthgrab" : "tiffingrab");
  if (health && groups.length === 0) return null;
  return { site, groups, origin: health ? healthOrigin() : publicOrigin(), schemaOrigin: publicOrigin() };
}

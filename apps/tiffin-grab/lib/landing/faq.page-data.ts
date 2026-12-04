import { loadFaqGroups } from "@/lib/landing/faq-data";
import type { PublicSite } from "@/lib/landing/public-shell.page-data";
import { healthOrigin, publicOrigin } from "@/lib/routing/apex";

/** The FAQ page of either site; null is no page (HealthGrab has none until a question is saved). */
export async function faqPageData(site: PublicSite, orgId: string | null) {
  const health = site === "health";
  const groups = await loadFaqGroups(orgId, health ? "healthgrab" : "tiffingrab");
  if (health && groups.length === 0) return null;
  return { site, groups, origin: health ? healthOrigin() : publicOrigin(), schemaOrigin: publicOrigin() };
}

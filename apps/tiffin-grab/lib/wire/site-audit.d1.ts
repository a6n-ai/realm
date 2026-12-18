import { db } from "@/db/d1/client";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { revalidatePublicSiteD1 } from "@/lib/landing/revalidate-site.d1";
export { publicApiCache, publicSiteState, revalidateSitePaths } from "@/lib/landing/site-state";
/** Audit and public-site cache helpers with the same names and arguments as the Postgres modules, bound to the Worker's D1 database. */
export const recordAudit = (entry: Parameters<typeof recordAuditD1>[1], opts?: Parameters<typeof recordAuditD1>[2]) => recordAuditD1(db, entry, opts);
export const revalidatePublicSite = () => revalidatePublicSiteD1(db);

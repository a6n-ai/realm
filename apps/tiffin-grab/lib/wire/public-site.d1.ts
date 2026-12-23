// What the public discovery routes call (sitemap, llms.txt, llms-full.txt, pricing.md, agents-md, the v1 API and MCP), with the same names as
// the Postgres modules they read from, so each route only changes its import path. The global db is bound here once.
import { db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { healthFaqsExistD1, loadFaqGroupsD1 } from "@/lib/landing/faq-data.d1";
import { loadSiteFactsD1 } from "@/lib/landing/site-facts.d1";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { loadPublicD1 } from "@/lib/public-api/load.d1";
import type { Brand } from "@/lib/brand";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";

export const loadSiteFacts = () => loadSiteFactsD1(db);
export const reviewsConnected = (site: Brand) => reviewsD1(db).reviewsConnected(site);
export const loadFaqGroups = (orgId: string | null, site: Brand) => loadFaqGroupsD1(db, orgId, site);
export const healthFaqsExist = () => healthFaqsExistD1(db);
export const loadCatalogSnapshot = async (orgId?: string | null) => loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db), orgId);
export const getTrialSettings = () => getTrialSettingsD1(db, null);
export const loadPublic = loadPublicD1(db, resolveRequestOrg);

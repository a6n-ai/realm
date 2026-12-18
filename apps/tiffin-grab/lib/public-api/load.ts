import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { buildLandingPromos } from "@/lib/landing/promos";
import { publicApiCache } from "@/lib/landing/revalidate-site";
import { loadSiteFacts } from "@/lib/landing/site-facts";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { buildReferralOffer } from "@/lib/referrals/offer";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { menuService } from "@/lib/menu/menu.service";
import { contactBody, deliveryBody, faqBody, menuBody, plansBody, promotionsBody, referralBody } from "@/lib/public-api/data";
import { deliveryCheck } from "@/lib/public-api/postal";
import { publicOrigin } from "@/lib/routing/apex";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

// Answers shared through Workers KV (L1 in-process, then KV) for an hour, cleared by every public-site edit
// (publicApiCache in revalidate-site.ts). MCP tool calls are POSTs, which the edge cache never stores. Bodies are plain JSON.
const cached = <T>(key: string, load: () => Promise<T>) => () => publicApiCache.getOrSet(key, load);

// Each public answer, loaded and shaped once: the v1 routes and the MCP tools both call these.
// check() is not memoized per postal code: it reads the catalog snapshot, which loadCatalogSnapshot already caches in KV.
export const loadPublic = {
  plans: cached("plans", async () => plansBody(await loadSiteFacts(), publicOrigin())),
  delivery: cached("delivery", async () => {
    const [facts, catalog] = await Promise.all([loadSiteFacts(), loadCatalogSnapshot()]);
    return deliveryBody(facts, catalog, publicOrigin());
  }),
  /** `postal` already normalized (normalizePostal). */
  check: async (postal: string) => {
    const orgId = await resolveRequestOrg();
    return deliveryCheck((await loadCatalogSnapshot(orgId)).zones, postal, orgId);
  },
  promotions: cached("promotions", async () => promotionsBody(await buildLandingPromos("tiffingrab"), publicOrigin())),
  // The brand's published week, as /menu shows it.
  menu: cached("menu", async () => {
    const [pub, { timezone }] = await Promise.all([menuService.getPublishedWeek("tiffin", undefined, null), getAppSettings()]);
    const board = pub ? buildWeekBoard(pub, timezone, await menuService.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks)) : { days: [], rows: [], weekend: null };
    return menuBody(pub?.weekStart ?? null, board, publicOrigin());
  }),
  referral: cached("referral", async () => referralBody(await buildReferralOffer(), publicOrigin())),
  faq: cached("faq", async () => faqBody(await loadFaqGroups(null, "tiffingrab"), publicOrigin())),
  contact: async () => contactBody(publicOrigin()),
};

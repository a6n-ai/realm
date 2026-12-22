import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { loadFaqGroupsD1 } from "@/lib/landing/faq-data.d1";
import { buildLandingPromosD1 } from "@/lib/landing/promos.d1";
import { loadSiteFactsD1 } from "@/lib/landing/site-facts.d1";
import { publicApiCache } from "@/lib/landing/site-state";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { contactBody, deliveryBody, faqBody, menuBody, plansBody, promotionsBody, referralBody } from "@/lib/public-api/data";
import { deliveryCheck } from "@/lib/public-api/postal";
import { buildReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { publicOrigin } from "@/lib/routing/apex";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

const cached = <T>(key: string, load: () => Promise<T>) => () => publicApiCache.getOrSet(key, load);

/** The public answers on D1, same shapes and same shared cache keys as `loadPublic`. `requestOrg` is the client the front door resolved, or null. */
export function loadPublicD1(db: Db, requestOrg: () => Promise<string | null>) {
  return {
    plans: cached("plans", async () => plansBody(await loadSiteFactsD1(db), publicOrigin())),
    delivery: cached("delivery", async () => {
      const [facts, catalog] = await Promise.all([loadSiteFactsD1(db), getAppSettingsD1(db).then((s) => loadCatalogSnapshotCachedD1(db, s))]);
      return deliveryBody(facts, catalog, publicOrigin());
    }),
    /** `postal` already normalized (normalizePostal). */
    check: async (postal: string) => {
      const orgId = await requestOrg();
      return deliveryCheck((await loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db), orgId)).zones, postal, orgId);
    },
    promotions: cached("promotions", async () => promotionsBody(await buildLandingPromosD1(db, "tiffingrab"), publicOrigin())),
    menu: cached("menu", async () => {
      const menu = menuPublicD1(db);
      const [pub, { timezone }] = await Promise.all([menu.getPublishedWeek("tiffin", undefined, null), getAppSettingsD1(db)]);
      const board = pub ? buildWeekBoard(pub, timezone, await menu.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks)) : { days: [], rows: [], weekend: null };
      return menuBody(pub?.weekStart ?? null, board, publicOrigin());
    }),
    referral: cached("referral", async () => referralBody(await buildReferralOfferD1(db), publicOrigin())),
    faq: cached("faq", async () => faqBody(await loadFaqGroupsD1(db, null, "tiffingrab"), publicOrigin())),
    contact: async () => contactBody(publicOrigin()),
  };
}

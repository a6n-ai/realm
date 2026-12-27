import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { listAvailableCoupons } from "@/lib/coupons/coupons.service.d1";
import { loadHealthFormInputsD1, loadSectionInputsD1 } from "@/lib/health-form/inputs.d1";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { openModesD1 } from "@/lib/mode/open-modes.d1";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { findReferrerByCode } from "@/lib/referrals/referrals.service.d1";
import { getAppSettingsD1, getDiscountPolicyD1 } from "@/lib/settings/settings.d1";
import { loadBuilderInputsD1 } from "@/lib/wizard/builder-inputs.d1";
import { subscribeWith } from "./subscribe-core";

export { subscribeText, type SubscribeParams, type SubscribeRequest } from "./subscribe-core";

/** The signed-out builder and its helpers, reading D1. */
export const subscribeD1 = (db: Db) =>
  subscribeWith({
    loadCatalogSnapshot: async (orgId) => loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db), orgId),
    listAvailableCoupons: () => listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }, undefined),
    loadBuilderInputs: (orgId) => loadBuilderInputsD1(db, orgId),
    summaryOrNull: (site) => reviewsD1(db).summaryOrNull(site),
    openModes: (orgId) => openModesD1(db, orgId),
    loadHealthFormInputs: loadHealthFormInputsD1(db),
    loadSectionInputs: loadSectionInputsD1(db),
    findReferrerByCode: (code) => findReferrerByCode(db, code),
    loadReferralOffer: () => loadReferralOfferD1(db),
  });

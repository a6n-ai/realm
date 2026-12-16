import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { couponsService } from "@/lib/coupons/coupons.service";
import { loadHealthFormInputs } from "@/lib/health-form/inputs";
import { summaryOrNull } from "@/lib/landing/reviews";
import { openModes } from "@/lib/mode/open-modes";
import { loadReferralOffer } from "@/lib/referrals/offer";
import { findReferrerByCode } from "@/lib/referrals/referrals.service";
import { loadBuilderInputs } from "@/lib/wizard/builder-inputs";
import { subscribeWith } from "./subscribe-core";

export { subscribeText, type SubscribeParams, type SubscribeRequest } from "./subscribe-core";

export const { quoteModeHref, subscribePageData, referralShare } = subscribeWith({
  loadCatalogSnapshot,
  listAvailableCoupons: () => couponsService.listAvailable(),
  loadBuilderInputs,
  summaryOrNull,
  openModes,
  loadHealthFormInputs,
  findReferrerByCode: (code) => findReferrerByCode(code),
  loadReferralOffer,
});

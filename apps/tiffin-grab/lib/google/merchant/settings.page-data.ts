import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { googleConnection } from "@/lib/google/config";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { googleMerchant, merchantDeps } from "./config";
import { loadDetails, loadImages } from "./details-store";
import { merchantPageWith } from "./settings-core";
import { loadStore } from "./store-config";

/** What the Merchant Center settings page shows, named field by field: never a stored config blob. */
export const googleMerchantPageData = merchantPageWith({
  merchantConfig: () => googleMerchant.get(),
  googleStatus: () => googleConnection.status(),
  catalog: () => loadCatalogSnapshot(),
  trial: () => getTrialSettings(),
  settings: getAppSettings,
  details: loadDetails,
  images: loadImages,
  loadStore,
  canPublish: () => merchantDeps.canPublish(),
});

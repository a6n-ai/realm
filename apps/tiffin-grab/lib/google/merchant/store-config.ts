import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { googleMerchant } from "./config";
import { storeWith } from "./store-config-core";

export const loadStore = storeWith({
  merchantConfig: () => googleMerchant.get(),
  catalog: () => loadCatalogSnapshot(),
  trial: () => getTrialSettings(),
  settings: getAppSettings,
  brandAddress: getBrandOrganizationAddress,
});

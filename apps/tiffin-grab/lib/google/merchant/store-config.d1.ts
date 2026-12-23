import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { integrationsKeyStore } from "@/lib/payments/integrations-config.d1";
import { createMerchantSlice, MERCHANT_KEY } from "./connection";
import { storeWith } from "./store-config-core";

/** Uncached, like the Postgres slice: a sync decides what to delete from this. */
export const googleMerchantD1 = (db: Db) => createMerchantSlice({ store: integrationsKeyStore(db, MERCHANT_KEY) });

export const loadStoreD1 = (db: Db) =>
  storeWith({
    merchantConfig: () => googleMerchantD1(db).get(),
    catalog: async () => loadCatalogSnapshotD1(db, await getAppSettingsD1(db)),
    trial: () => getTrialSettingsD1(db, null),
    settings: () => getAppSettingsD1(db),
    brandAddress: () => getBrandOrganizationAddress(db),
  });

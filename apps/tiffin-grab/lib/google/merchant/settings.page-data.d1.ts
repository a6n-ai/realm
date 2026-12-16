import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { googleConnectionD1 } from "@/lib/google/config.d1";
import { publicOrigin } from "@/lib/routing/apex";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { loadDetailsD1, loadImagesD1 } from "./details-store.d1";
import { merchantPageWith } from "./settings-core";
import { publishableOrigin } from "./status";
import { googleMerchantD1, loadStoreD1 } from "./store-config.d1";

/** What the Merchant Center settings page shows, on D1. The Google mock is a local-dev Postgres aid, so it is not read here. */
export const googleMerchantPageDataD1 = (db: Db) =>
  merchantPageWith({
    merchantConfig: () => googleMerchantD1(db).get(),
    googleStatus: () => googleConnectionD1(db).status(),
    catalog: async () => loadCatalogSnapshotD1(db, await getAppSettingsD1(db)),
    trial: () => getTrialSettingsD1(db, null),
    settings: () => getAppSettingsD1(db),
    details: () => loadDetailsD1(db),
    images: () => loadImagesD1(db),
    loadStore: loadStoreD1(db),
    canPublish: () => publishableOrigin(publicOrigin()),
  });

import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { loadDetailsD1, loadImagesD1 } from "@/lib/google/merchant/details-store.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { shapeSize } from "./size.shape";

export async function sizePageDataD1(db: Db, key: string) {
  const settings = await getAppSettingsD1(db);
  const [catalog, trial, details, images] = await Promise.all([loadCatalogSnapshotCachedD1(db, settings), getTrialSettingsD1(db, null), loadDetailsD1(db), loadImagesD1(db)]);
  return shapeSize(key, { catalog, trial, currency: settings.currency, details, images });
}

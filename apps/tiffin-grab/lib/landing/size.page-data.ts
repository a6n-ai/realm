import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadDetails, loadImages } from "@/lib/google/merchant/details-store";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { shapeSize } from "./size.shape";

export async function sizePageData(key: string) {
  const [catalog, trial, { currency }, details, images] = await Promise.all([loadCatalogSnapshot(), getTrialSettings(), getAppSettings(), loadDetails(), loadImages()]);
  return shapeSize(key, { catalog, trial, currency, details, images });
}

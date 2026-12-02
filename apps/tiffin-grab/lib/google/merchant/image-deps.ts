import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { filesPublicBaseUrl } from "@/lib/runtime/env";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { googleMerchant } from "./config";
import type { ImageDeps } from "./image-save";
import { listedSizes } from "./products";

/** The real catalog, files base and Merchant settings behind setSizeImage. */
export async function imageDeps(): Promise<ImageDeps> {
  return {
    base: filesPublicBaseUrl(),
    onSale: async () => {
      const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
      return listedSizes(catalog, trial).map((s) => s.key);
    },
    images: { get: async () => (await googleMerchant.get()).images, set: async (images) => void (await googleMerchant.update({ images })) },
  };
}

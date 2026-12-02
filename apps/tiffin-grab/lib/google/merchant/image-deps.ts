import { ValidationError } from "@foundry/commons";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { filesPublicBaseUrl } from "@/lib/runtime/env";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import type { ImageDeps } from "./image-save";
import { saveImage } from "./details-store";
import { listedSizes } from "./products";

/** The real catalog, files base and Merchant settings behind setSizeImage. */
export async function imageDeps(): Promise<ImageDeps> {
  return {
    base: filesPublicBaseUrl(),
    onSale: async () => {
      const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
      return listedSizes(catalog, trial).map((s) => s.key);
    },
    save: async (mealKey, url) => {
      if (!(await saveImage(mealKey, url))) throw new ValidationError("That meal size no longer exists");
    },
  };
}

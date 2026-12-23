import { ValidationError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { filesPublicBaseUrl } from "@/lib/runtime/env";
import { getTrialSettings } from "@/lib/wire/order-form.d1";
import type { ImageDeps } from "./image-save";
import { saveImageD1 } from "./details-store.d1";
import { listedSizes } from "./products";

export async function imageDeps(): Promise<ImageDeps> {
  return {
    base: filesPublicBaseUrl(),
    onSale: async () => {
      const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
      return listedSizes(catalog, trial).map((s) => s.key);
    },
    save: async (mealKey, url) => {
      if (!(await saveImageD1(db, mealKey, url))) throw new ValidationError("That meal size no longer exists");
    },
  };
}

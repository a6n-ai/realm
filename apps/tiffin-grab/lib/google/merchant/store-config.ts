import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { CONTACT_EMAIL } from "@/lib/brand";
import { publicOrigin } from "@/lib/routing/apex";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service";
import { getAppSettings } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { googleMerchant } from "./config";
import { deliveryCharge, listedSizes } from "./products";
import { resolveStore, storeDefaults } from "./store-settings";

/** The store settings as saved, their defaults, and the two merged: what a push sends. */
export async function loadStore() {
  const [cfg, catalog, trial, { currency, timezone, cutoffHour }, address] = await Promise.all([googleMerchant.get(), loadCatalogSnapshot(), getTrialSettings(), getAppSettings(), getBrandOrganizationAddress()]);
  const first = listedSizes(catalog, trial)[0];
  const defaults = storeDefaults({ origin: publicOrigin(), email: CONTACT_EMAIL, deliveryPrice: deliveryCharge(catalog, first?.price ?? 0), cutoffHour, timezone, address });
  return { saved: cfg.store, defaults, values: resolveStore(cfg.store, defaults), ctx: { currency, cutoffHour, timezone }, pushedAt: cfg.pushedAt, savedAt: cfg.storeSavedAt };
}

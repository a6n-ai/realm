import { CONTACT_EMAIL } from "@/lib/brand";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { publicOrigin } from "@/lib/routing/apex";
import type { TrialSettings } from "@/lib/trial/schedule";
import type { MerchantConfig } from "./connection";
import { deliveryCharge, listedSizes } from "./products";
import { resolveStore, storeDefaults } from "./store-settings";

/** What the store settings read, so one body of logic serves both the Postgres and the D1 store. */
export type StoreDeps = {
  merchantConfig(): Promise<MerchantConfig>;
  catalog(): Promise<CatalogSnapshot>;
  trial(): Promise<TrialSettings>;
  settings(): Promise<{ currency: string; timezone: string; standingCutoffHour: number }>;
  brandAddress(): Promise<string | null>;
};

export const storeWith = (d: StoreDeps) => async function loadStore() {
  const [cfg, catalog, trial, { currency, timezone, standingCutoffHour: cutoffHour }, address] = await Promise.all([d.merchantConfig(), d.catalog(), d.trial(), d.settings(), d.brandAddress()]);
  const first = listedSizes(catalog, trial)[0];
  const defaults = storeDefaults({ origin: publicOrigin(), email: CONTACT_EMAIL, deliveryPrice: deliveryCharge(catalog, first?.price ?? 0), cutoffHour, timezone, address });
  return { saved: cfg.store, defaults, values: resolveStore(cfg.store, defaults), ctx: { currency, cutoffHour, timezone }, pushedAt: cfg.pushedAt, savedAt: cfg.storeSavedAt };
};

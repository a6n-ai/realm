import { randomUUID } from "node:crypto";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { googleConnection } from "@/lib/google/config";
import { integrationsKeyStore } from "@/lib/payments/integrations-config";
import { publicOrigin } from "@/lib/routing/apex";
import { acquireLease, releaseLease } from "@/lib/runtime/lease";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { loadDetails, loadImages } from "./details-store";
import { createMerchantSlice } from "./connection";
import { publishableOrigin } from "./status";
import { syncMerchant, type SyncDeps } from "./sync";

// Uncached reads: a sync decides what to delete from this.
export const googleMerchant = createMerchantSlice({ store: integrationsKeyStore("googleMerchant") });

const LOCK = "google-merchant:run";
const LOCK_MS = 3 * 60 * 1000;
// Set only by the local Google mock preloaded into `next dev`, which answers every Google call from memory.
const mocked = () => process.env.NODE_ENV !== "production" && (globalThis as { googleApiMock?: boolean }).googleApiMock === true;

export const merchantDeps: SyncDeps = {
  async lock() {
    const holder = randomUUID();
    return (await acquireLease(LOCK, holder, LOCK_MS)) ? () => releaseLease(LOCK, holder) : null;
  },
  canPublish: () => publishableOrigin(publicOrigin()) || mocked(),
  merchant: googleMerchant,
  token: () => googleConnection.accessToken(["https://www.googleapis.com/auth/content"]),
  async load() {
    // App-wide trial settings: this runs from the wake workflow, with no request to resolve a client from.
    const [catalog, trial, { currency }, details, images] = await Promise.all([loadCatalogSnapshot(), getTrialSettings(), getAppSettings(), loadDetails(), loadImages()]);
    return { catalog, trial, currency, origin: publicOrigin(), details, images };
  },
};

export const runMerchantSync = () => syncMerchant(merchantDeps);

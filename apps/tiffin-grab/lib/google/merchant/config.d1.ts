import { randomUUID } from "node:crypto";
import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { googleConnectionD1 } from "@/lib/google/config.d1";
import { publicOrigin } from "@/lib/routing/apex";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { loadDetailsD1, loadImagesD1 } from "./details-store.d1";
import { googleMerchantD1 } from "./store-config.d1";
import { publishableOrigin } from "./status";
import type { SyncDeps } from "./sync";

const LOCK = "google-merchant:run";
const LOCK_MS = 3 * 60 * 1000;
// Set only by the local Google mock, which answers every Google call from memory.
const mocked = () => process.env.NODE_ENV !== "production" && (globalThis as { googleApiMock?: boolean }).googleApiMock === true;

/** The Merchant Center sync's dependencies on D1: the run lock is a runtime lease, and the catalog is read with no client (app-wide). */
export const merchantDepsD1 = (db: Db): SyncDeps => ({
  async lock() {
    const holder = randomUUID();
    return (await acquireLease(LOCK, holder, LOCK_MS)) ? () => releaseLease(LOCK, holder) : null;
  },
  canPublish: () => publishableOrigin(publicOrigin()) || mocked(),
  merchant: googleMerchantD1(db),
  token: () => googleConnectionD1(db).accessToken(["https://www.googleapis.com/auth/content"]),
  async load() {
    const settings = await getAppSettingsD1(db);
    const [catalog, trial, details, images] = await Promise.all([loadCatalogSnapshotD1(db, settings), getTrialSettingsD1(db, null), loadDetailsD1(db), loadImagesD1(db)]);
    return { catalog, trial, currency: settings.currency, origin: publicOrigin(), details, images };
  },
});

import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { buildFacts, type SiteFacts } from "./site-facts.pure";

/** Everything the FAQ, llms.txt and pricing.md say about the business, read once from live data. */
export async function loadSiteFactsD1(db: Db): Promise<SiteFacts> {
  const settings = await getAppSettingsD1(db);
  const [catalog, trialSettings] = await Promise.all([loadCatalogSnapshotD1(db, settings), getTrialSettingsD1(db, null)]);
  return buildFacts(catalog, settings.currency, trialSettings);
}

import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { buildFacts, type SiteFacts } from "./site-facts.pure";

export { buildFacts, type FactPlan, type FactSize, type SiteFacts } from "./site-facts.pure";

export async function loadSiteFacts(): Promise<SiteFacts> {
  const [catalog, { currency }, trialSettings] = await Promise.all([loadCatalogSnapshot(), getAppSettings(), getTrialSettings()]);
  return buildFacts(catalog, currency, trialSettings);
}

import { integrationsMasterKey } from "@/lib/runtime/env";
import { integrationsConfigReadStore, integrationsKeyStore } from "@/lib/payments/integrations-config";
import { createGoogleConnection } from "./connection";

// App-wide, not per site: both sites share one Google Cloud project.
export const googleConnection = createGoogleConnection({
  store: integrationsKeyStore("google"),
  readStore: integrationsConfigReadStore,
  masterKey: integrationsMasterKey,
});

import type { Db } from "@/db/d1/client";
import { integrationsConfigReadStore, integrationsKeyStore } from "@/lib/payments/integrations-config.d1";
import { integrationsMasterKey } from "@/lib/runtime/env";
import { createGoogleConnection } from "./connection";

// App-wide, not per site: both sites share one Google Cloud project.
export const googleConnectionD1 = (db: Db) => createGoogleConnection({
  store: integrationsKeyStore(db, "google"),
  readStore: integrationsConfigReadStore(db),
  masterKey: integrationsMasterKey,
});

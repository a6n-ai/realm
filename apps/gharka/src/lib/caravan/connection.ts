import type { CaravanBinding } from "@caravan/sdk";
import { createCaravanConnection } from "@foundry/caravan";
import { caravanPlugin } from "@foundry/caravan/server";
import { ValidationError } from "@foundry/commons";
import type { CrmDb } from "../../db/client";
import type { Env } from "../../env";
import { integrationsStore } from "../payments/store";
import { readSecret } from "../secrets";

/** One kitchen's link to its Caravan organization. The master key is read once here, since @foundry/caravan reads it synchronously. */
export async function caravanFor(env: Env, db: CrmDb, org: string) {
  const key = await readSecret(env.INTEGRATIONS_ENCRYPTION_KEY);
  const deps = { store: integrationsStore(db, org), masterKey: () => key };
  const connection = createCaravanConnection({
    ...deps,
    transport: () => {
      if (!env.CARAVAN) throw new ValidationError("Caravan is not available on this server");
      return { binding: env.CARAVAN as unknown as CaravanBinding };
    },
  });
  const plugin = caravanPlugin(deps);
  return {
    status: connection.status,
    client: connection.client,
    /** Checks the key with Caravan before it is saved. */
    async connect(apiKey: string) {
      await connection.connect(apiKey);
      await plugin.install();
    },
    /** Also forgets the key. */
    disconnect: () => plugin.uninstall(),
  };
}

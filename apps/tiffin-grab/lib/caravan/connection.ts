import { createCaravanConnection } from "@foundry/caravan";
import { ValidationError } from "@foundry/commons";
import type { CaravanBinding } from "@caravan/sdk";
import { cfEnv, type CfEnv } from "@/lib/runtime/cf-env";
import { integrationsMasterKey } from "@/lib/runtime/env";
import { integrationsConfigReadStore, integrationsKeyStore } from "@/lib/wire/config-modules.d1";

export const CARAVAN_NOT_CONNECTED = "Caravan is not connected. Add it in Settings > Integrations.";

// Off Workers (dev, tests) there is no Cloudflare context, so there is no binding.
function caravanBinding(): CaravanBinding {
  let env: Partial<CfEnv> = {};
  try {
    env = cfEnv();
  } catch {}
  if (!env.CARAVAN) throw new Error("caravan binding missing");
  return env.CARAVAN as unknown as CaravanBinding;
}

export const caravanDeps = { store: integrationsKeyStore("caravan"), readStore: integrationsConfigReadStore, masterKey: integrationsMasterKey };

export const caravanConnection = createCaravanConnection({ ...caravanDeps, transport: () => ({ binding: caravanBinding() }) });

/** Entry guard for staff actions: with Caravan not connected, say so instead of calling it. */
export async function assertCaravanConnected(): Promise<void> {
  if (!(await caravanConnection.status()).connected) throw new ValidationError(CARAVAN_NOT_CONNECTED);
}

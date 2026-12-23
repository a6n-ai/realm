import { createCaravanClient, type CaravanBinding, type CaravanClient } from "@caravan/sdk";
import { cfEnv, type CfEnv } from "@/lib/runtime/cf-env";

let testClient: CaravanClient | null = null;

export function setCaravanClientForTests(client: CaravanClient | null): void {
  testClient = client;
}

// Off Workers (dev, tests) there is no Cloudflare context, so there is no binding.
function bindings(): Partial<CfEnv> {
  try {
    return cfEnv();
  } catch {
    return {};
  }
}

export function caravanClient(): CaravanClient {
  if (testClient) return testClient;
  const env = bindings();
  if (!env.CARAVAN) throw new Error("caravan binding missing");
  return createCaravanClient({ apiKey: env.CARAVAN_API_KEY ?? "", binding: env.CARAVAN as unknown as CaravanBinding });
}

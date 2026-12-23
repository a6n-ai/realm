import type { CaravanClient } from "@caravan/sdk";
import { ValidationError } from "@foundry/commons";
import { CARAVAN_NOT_CONNECTED, caravanConnection } from "./connection";

let testClient: CaravanClient | null = null;

export function setCaravanClientForTests(client: CaravanClient | null): void {
  testClient = client;
}

export async function caravanClient(): Promise<CaravanClient> {
  if (testClient) return testClient;
  const client = await caravanConnection.client();
  if (!client) throw new ValidationError(CARAVAN_NOT_CONNECTED);
  return client;
}

import { getDb } from "../../db/client";
import type { Env } from "../../env";
import { soleOrganization } from "../campaigns/audience";
import { readSecret } from "../secrets";

type Rpc = Record<string, (apiKey: string, ...args: unknown[]) => Promise<unknown>>;
export type RelayCall = <T>(method: string, ...args: unknown[]) => Promise<T>;

/**
 * Calls into Gharka's Relay app through the RELAY service binding, its key bound. Null when there is no key (local dev, or a
 * store without the secret), or when more than one organisation exists, so a screen says "not set up" instead of showing
 * one kitchen's data to another: Relay holds one app for every kitchen.
 */
export async function relayCall(env: Env): Promise<RelayCall | null> {
  if (!env.RELAY) return null;
  const apiKey = await readSecret(env.RELAY_API_KEY).catch(() => undefined);
  if (!apiKey || !(await soleOrganization(getDb(env)))) return null;
  const rpc = env.RELAY as unknown as Rpc;
  return <T>(method: string, ...args: unknown[]) => rpc[method]!(apiKey, ...args) as Promise<T>;
}

import { ValidationError } from "@foundry/commons";
import { integrationSlice } from "@foundry/commons/plugin-kit";
import { integrationsConfigReadStore, integrationsConfigStore, isInstalled } from "@/lib/payments/integrations-config";
import { optimoRouteConfigSchema, type OptimoRouteDuration } from "./config.schema";

// Rides in integrations_config, which is z.loose() so this app-local key survives another plugin's save.
const OPTIMOROUTE_KEY = "optimoroute" as const;

export type { OptimoRouteDuration };

export const optimoRouteSlice = integrationSlice(OPTIMOROUTE_KEY, optimoRouteConfigSchema, {
  store: integrationsConfigStore,
  readStore: integrationsConfigReadStore,
});
export const getOptimoRouteConfig = optimoRouteSlice.get;
export const updateOptimoRouteConfig = optimoRouteSlice.update;

/** Entry guard for admin actions: with OptimoRoute off, say so instead of calling it. */
export async function assertOptimoInstalled(): Promise<void> {
  if (!(await isInstalled(OPTIMOROUTE_KEY))) throw new ValidationError("OptimoRoute is not installed. Add it in Settings > Integrations.");
}

/**
 * The API key is a server-only env var, never a column and never in the config blob — the
 * same rule CLOVER_APP_SECRET follows. It can create and delete real delivery orders, so
 * it must not be reachable from a client bundle or an admin JSON payload.
 */
export function optimoRouteApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.OPTIMOROUTE_API_KEY?.trim() || null;
}

/** Safe for the admin UI: says whether a key exists, never what it is. */
export type OptimoRouteStatus = {
  installed: boolean;
  sendLoad: boolean;
  hasApiKey: boolean;
  duration: OptimoRouteDuration;
};

export async function getOptimoRouteStatus(): Promise<OptimoRouteStatus> {
  const cfg = await getOptimoRouteConfig();
  return { installed: cfg.installed, sendLoad: cfg.sendLoad, hasApiKey: optimoRouteApiKey() != null, duration: cfg.duration };
}

export function stopDuration(
  d: OptimoRouteDuration,
  input: { city: string | null; upstairs: boolean; extraTiffins?: number },
): number {
  return baseDuration(d, input) + Math.max(0, input.extraTiffins ?? 0) * d.perExtraTiffin;
}

function baseDuration(d: OptimoRouteDuration, input: { city: string | null; upstairs: boolean }): number {
  const slow = d.slowCities.includes((input.city ?? "").trim().toLowerCase());
  if (slow && input.upstairs) return d.slowCityUpstairs;
  if (slow) return d.slowCity;
  if (input.upstairs) return d.upstairs;
  return d.base;
}

/** The spreadsheet's own signal: "upstairs delivery" written into the free-text note. */
export function looksUpstairs(notes: string | null | undefined): boolean {
  return /upstairs/i.test(notes ?? "");
}

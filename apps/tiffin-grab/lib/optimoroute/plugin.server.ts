import type { PluginServer } from "@foundry/commons/plugin";
import { slicePlugin } from "@foundry/commons/plugin-kit";
import { integrationSlice } from "@foundry/commons/plugin-kit";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/wire/config-modules.d1";
// The API key is a server env var, never a column.
const optimoRouteApiKey = () => process.env.OPTIMOROUTE_API_KEY?.trim() || null;
import { optimoRouteConfigSchema } from "./config.schema";
import { OPTIMOROUTE_PLUGIN, optimoRouteNavSections } from "./plugin";

// Rides in integrations_config, which is z.loose(), so this app-local key survives another plugin's save.
const optimoRouteSlice = integrationSlice("optimoroute", optimoRouteConfigSchema, { store: integrationsConfigStore, readStore: integrationsConfigReadStore });

// The API key stays a server env var (it can create and delete real deliveries), so only the
// installed flag and routing options live in the slice.
export function optimoRoutePlugin(): PluginServer {
  return {
    ...slicePlugin({
      id: OPTIMOROUTE_PLUGIN.id,
      slice: optimoRouteSlice,
      statusLabel: () => (optimoRouteApiKey() ? "Connected" : "Missing API key"),
    }),
    nav: optimoRouteNavSections,
  };
}

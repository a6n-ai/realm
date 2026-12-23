import { createAppCaches } from "@foundry/commons";

/**
 * `sharedCache`: in-process LRU, then the CACHE KV namespace on Workers. `configCache`: admin-edited config, 5 s
 * per-isolate LRU on Workers, evict on every write.
 */
export const { sharedCache, configCache } = createAppCaches({
  kv: async () => (await import("@/lib/runtime/cf-env")).cfEnv().CACHE,
});

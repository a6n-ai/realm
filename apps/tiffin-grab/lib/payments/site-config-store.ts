import type { IntegrationsConfig, IntegrationsConfigStore } from "@foundry/clover";
import type { Brand } from "@/lib/brand";

type Slice = Record<string, unknown>;
const isSlice = (v: unknown): v is Slice => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Shows one site's settings to a plugin instance. `tiffingrab` is the store unchanged; `healthgrab` reads
 * and writes the `sites.healthgrab` sub-object of the integrations blob, so each site has its own IDs and
 * tokens. Install state stays per plugin: the top-level `installed` flag is copied into the view on read
 * and never written to the sub-object.
 */
export function siteConfigStore(store: IntegrationsConfigStore, site: Brand): IntegrationsConfigStore {
  if (site === "tiffingrab") return store;
  const view = (cfg: IntegrationsConfig): IntegrationsConfig => {
    const root = cfg as Slice;
    const own = isSlice(root.sites) && isSlice(root.sites[site]) ? (root.sites[site] as Slice) : {};
    const out: Slice = { ...own };
    for (const [key, top] of Object.entries(root)) {
      if (isSlice(top) && typeof top.installed === "boolean") out[key] = { ...(isSlice(own[key]) ? own[key] : {}), installed: top.installed };
    }
    return out as IntegrationsConfig;
  };
  return {
    get: async () => view(await store.get()),
    async set(next) {
      const cfg = (await store.get()) as Slice;
      const sub: Slice = {};
      for (const [key, val] of Object.entries(next as Slice)) {
        if (isSlice(val)) {
          const { installed: _installed, ...rest } = val;
          sub[key] = rest;
        } else sub[key] = val;
      }
      await store.set({ ...cfg, sites: { ...(isSlice(cfg.sites) ? cfg.sites : {}), [site]: sub } } as IntegrationsConfig);
    },
  };
}

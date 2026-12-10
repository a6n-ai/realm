import type { Brand } from "@/src/lib/relay-embed.fns";
import { brandOfSite, campaignsOnRelay, embedMode } from "./embed-flag";
import { keyFor, type Keys } from "./embed-session";

export type CampaignsMode = { brand: Brand; onRelay: boolean; anyOn: boolean };

const logged = new Set<Brand>();
export const resetMissingKeyLog = () => logged.clear();

/**
 * Which campaigns UI a brand gets. The flag on with no key for that brand falls back to the old screens (history stays
 * readable); the old engine's create and send paths stay closed either way.
 */
export function campaignsMode(site: string | undefined, env: Keys & { CAMPAIGNS_ON_RELAY?: string }): CampaignsMode {
  const brand = brandOfSite(site);
  const anyOn = embedMode(env.CAMPAIGNS_ON_RELAY) !== "off";
  if (!campaignsOnRelay(env.CAMPAIGNS_ON_RELAY, brand)) return { brand, onRelay: false, anyOn };
  if (!keyFor(brand, env)) {
    if (!logged.has(brand)) {
      logged.add(brand);
      console.warn("[relay-embed] campaigns flag is on but the brand has no Relay key; showing the old screens", { brand });
    }
    return { brand, onRelay: false, anyOn };
  }
  return { brand, onRelay: true, anyOn };
}

import type { Brand } from "@/src/lib/relay-embed.fns";
import { brandOfSite, campaignsOnRelay, embedMode } from "./embed-flag";

export type Keys = { RELAY_API_KEY?: string; RELAY_API_KEY_HEALTH?: string };

const keyFor = (brand: Brand, env: Keys): string | undefined => (brand === "health" ? env.RELAY_API_KEY_HEALTH : env.RELAY_API_KEY);

export type CampaignsMode = { brand: Brand; onRelay: boolean; anyOn: boolean; gated: boolean };

const logged = new Set<Brand>();
export const resetMissingKeyLog = () => logged.clear();

/**
 * Which campaigns UI a brand gets. `gated` is the flag being on for the brand: the old engine's create and send paths are
 * closed then. With no key for that brand it is gated but not onRelay, so the old screens stay readable and say Relay is not set up.
 */
export function campaignsMode(site: string | undefined, env: Keys & { CAMPAIGNS_ON_RELAY?: string }): CampaignsMode {
  const brand = brandOfSite(site);
  const anyOn = embedMode(env.CAMPAIGNS_ON_RELAY) !== "off";
  if (!campaignsOnRelay(env.CAMPAIGNS_ON_RELAY, brand)) return { brand, onRelay: false, anyOn, gated: false };
  if (!keyFor(brand, env)) {
    if (!logged.has(brand)) {
      logged.add(brand);
      console.warn("[relay-embed] campaigns flag is on but the brand has no Relay key; showing the old screens read-only", { brand });
    }
    return { brand, onRelay: false, anyOn, gated: true };
  }
  return { brand, onRelay: true, anyOn, gated: true };
}

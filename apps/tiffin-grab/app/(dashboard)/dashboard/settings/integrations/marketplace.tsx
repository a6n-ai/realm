"use client";

import { CARAVAN_PLUGIN_ID } from "@foundry/caravan/plugin";
import type { PluginStatus } from "@foundry/commons/plugin";
import { PluginMarketplace } from "@foundry/ui/plugin-marketplace";
import { PAYMENT_PLUGIN_IDS, PLUGIN_METAS } from "@/lib/plugins";
import { setPluginInstalledAction } from "./actions";

async function setInstalled(id: string, installed: boolean) {
  const res = await setPluginInstalledAction(id, installed);
  if ("error" in res) return { error: res.error };
  // Removing keeps a plugin's saved settings, except Caravan's: its key is wiped, so there is nothing to undo.
  return !installed && id === CARAVAN_PLUGIN_ID ? { note: "Caravan removed. Its API key was deleted." } : {};
}

export function Marketplace({ statuses }: { statuses: Record<string, PluginStatus> }) {
  return <PluginMarketplace plugins={PLUGIN_METAS} statuses={statuses} setInstalled={setInstalled} ownPage={PAYMENT_PLUGIN_IDS} />;
}

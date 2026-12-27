import { CARAVAN_PLUGIN_META } from "@foundry/caravan/plugin";
import type { PluginMeta } from "@foundry/commons/plugin";
import { CASH_PLUGIN, STRIPE_PLUGIN } from "@foundry/payments/plugin";

const at = (page: string) => `/app/staff/settings/integrations/${page}`;

/** The plugins this kitchen offers, in card order. Add one here once the app is wired for it; one with its own tables also needs its migration. */
export const PLUGINS: readonly PluginMeta[] = [
  { ...CASH_PLUGIN, settingsHref: at("cash") },
  { ...STRIPE_PLUGIN, settingsHref: at("stripe") },
  { ...CARAVAN_PLUGIN_META, description: "Finds each delivery address, for the delivery map.", settingsHref: at("caravan") },
];

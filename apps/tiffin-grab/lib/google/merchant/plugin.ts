import { StoreIcon } from "lucide-react";
import type { PluginMeta } from "@foundry/commons/plugin";

export const MERCHANT_SETTINGS_HREF = "/dashboard/settings/google-merchant";

export const MERCHANT_PLUGIN_META: PluginMeta = {
  id: "googleMerchant",
  label: "Google Merchant Center",
  description: "List your meal sizes on Google, updated daily.",
  icon: StoreIcon,
  category: "Marketing",
  tone: "green",
  settingsHref: MERCHANT_SETTINGS_HREF,
};

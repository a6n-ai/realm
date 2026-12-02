import { CloudIcon } from "lucide-react";
import type { PluginMeta } from "@foundry/commons/plugin";

export const GOOGLE_SETTINGS_HREF = "/dashboard/settings/google";

export const GOOGLE_PLUGIN_META: PluginMeta = {
  id: "google",
  label: "Google",
  description: "Connect one Google Cloud project for the Google plugins.",
  icon: CloudIcon,
  category: "Operations",
  tone: "blue",
  settingsHref: GOOGLE_SETTINGS_HREF,
};

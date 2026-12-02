import type { PluginServer } from "@foundry/commons/plugin";
import { slicePlugin } from "@foundry/commons/plugin-kit";
import { googleStatusLabel } from "./connection";
import { googleConnection } from "./config";
import { GOOGLE_PLUGIN_META } from "./plugin";

export const googlePlugin = (): PluginServer => ({
  ...slicePlugin({ id: GOOGLE_PLUGIN_META.id, slice: googleConnection.slice }),
  async status() {
    const s = await googleConnection.status();
    return s.installed ? { installed: true, statusLabel: googleStatusLabel(s) } : { installed: false };
  },
});

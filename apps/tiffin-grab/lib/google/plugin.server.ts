import type { PluginServer } from "@foundry/commons/plugin";
import { slicePlugin } from "@foundry/commons/plugin-kit";
import { googleStatusLabel } from "./connection";
import { db } from "@/db/d1/client";
import { googleConnectionD1 } from "./config.d1";
import { GOOGLE_PLUGIN_META } from "./plugin";

const googleConnection = googleConnectionD1(db);

export const googlePlugin = (): PluginServer => ({
  ...slicePlugin({ id: GOOGLE_PLUGIN_META.id, slice: googleConnection.slice }),
  async status() {
    const s = await googleConnection.status();
    return s.installed ? { installed: true, statusLabel: googleStatusLabel(s) } : { installed: false };
  },
});

import type { PluginServer } from "@foundry/commons/plugin";
import { slicePlugin } from "@foundry/commons/plugin-kit";
import { db } from "@/db/d1/client";
import { merchantDepsD1 } from "./config.d1";
import { googleMerchantD1 } from "./store-config.d1";
import { MERCHANT_PLUGIN_META } from "./plugin";
import { BUSY, removeAllProducts } from "./sync";

const googleMerchant = googleMerchantD1(db);

export const merchantPlugin = (): PluginServer =>
  slicePlugin({
    id: MERCHANT_PLUGIN_META.id,
    slice: googleMerchant,
    requires: ["google"],
    statusLabel: (cfg) => (!cfg.accountId ? "Needs an account" : cfg.lastError ? "Last sync failed" : "Connected"),
    // Listings left behind would keep an old price for up to 30 days. A failed removal is recorded and does not block
    // uninstalling; a running sync does, or it would list products again afterwards.
    async onUninstall() {
      try {
        await removeAllProducts(merchantDepsD1(db));
        return { lastError: null };
      } catch (e) {
        const lastError = e instanceof Error ? e.message : "Could not remove products from Google";
        if (lastError === BUSY) throw e;
        return { lastError };
      }
    },
  });

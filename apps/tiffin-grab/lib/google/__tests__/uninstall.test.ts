import { describe, expect, it } from "vitest";
import type { PluginRegistry } from "@foundry/commons/plugin";
import { uninstallBlockers } from "@/lib/plugins";
import { PLUGINS } from "@/lib/plugins.server";

const plugin = (id: string, requires?: string[]) => ({ id, requires, status: async () => ({ installed: true }), install: async () => {}, uninstall: async () => {} });
const registry: PluginRegistry = [plugin("google"), plugin("googleMerchant", ["google"]), plugin("googleReviews")];

describe("uninstallBlockers", () => {
  it("keeps Google installed while Reviews or Merchant Center use it", () => {
    expect(uninstallBlockers(PLUGINS, "google", { googleReviews: { installed: true }, googleMerchant: { installed: true } })).toEqual([
      "Google Merchant Center",
      "Google Reviews",
    ]);
  });

  it("names the installed plugins that need this one", () => {
    expect(uninstallBlockers(registry, "google", { googleMerchant: { installed: true } })).toEqual(["Google Merchant Center"]);
  });

  it("allows removal once they are gone", () => {
    expect(uninstallBlockers(registry, "google", { googleMerchant: { installed: false }, googleReviews: { installed: true } })).toEqual([]);
  });
});

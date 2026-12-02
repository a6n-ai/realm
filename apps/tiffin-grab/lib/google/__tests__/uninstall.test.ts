import { describe, expect, it } from "vitest";
import type { PluginRegistry } from "@foundry/commons/plugin";
import { settingsPlugins, uninstallBlockers } from "@/lib/plugins";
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

describe("settingsPlugins", () => {
  const labels = (list: { label: string }[]) => list.map((m) => m.label);

  it("lists the installed plugins that have a settings page, Google ones apart", () => {
    const { google, other } = settingsPlugins(["google", "googleMerchant", "googleReviews", "google-analytics", "optimoroute", "payments"]);
    expect(labels(google)).toEqual(["Google", "Google Merchant Center", "Google Reviews", "Google Analytics"]);
    expect(labels(other)).toContain("OptimoRoute");
    expect(labels(other).some((l) => l.startsWith("Google"))).toBe(false);
  });

  it("leaves out what is not installed", () => {
    expect(settingsPlugins(["optimoroute"])).toMatchObject({ google: [] });
    expect(settingsPlugins([])).toEqual({ google: [], other: [] });
  });
});

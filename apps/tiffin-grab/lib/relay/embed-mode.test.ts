import { afterEach, describe, expect, it, vi } from "vitest";
import { campaignsMode, resetMissingKeyLog } from "./embed-mode";

const keys = { RELAY_API_KEY: "test-key-tiffin", RELAY_API_KEY_HEALTH: "test-key-health" };

afterEach(() => {
  vi.restoreAllMocks();
  resetMissingKeyLog();
});

describe("campaignsMode", () => {
  it("is the old UI for every brand when the flag is off, unset or unknown", () => {
    for (const flag of [undefined, "off", "bogus"]) {
      expect(campaignsMode("healthgrab", { ...keys, CAMPAIGNS_ON_RELAY: flag })).toEqual({ brand: "health", onRelay: false, anyOn: false });
    }
  });

  it("renders Relay only for the brand the flag names, and says when another brand is on", () => {
    const env = { ...keys, CAMPAIGNS_ON_RELAY: "health" };
    expect(campaignsMode("healthgrab", env)).toEqual({ brand: "health", onRelay: true, anyOn: true });
    expect(campaignsMode("tiffingrab", env)).toEqual({ brand: "tiffin", onRelay: false, anyOn: true });
    expect(campaignsMode(undefined, { ...keys, CAMPAIGNS_ON_RELAY: "all" })).toEqual({ brand: "tiffin", onRelay: true, anyOn: true });
  });

  it("falls back to the old UI and logs once when the flag is on but the brand's key is unset", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = { RELAY_API_KEY: "test-key-tiffin", CAMPAIGNS_ON_RELAY: "all" };
    expect(campaignsMode("healthgrab", env)).toEqual({ brand: "health", onRelay: false, anyOn: true });
    campaignsMode("healthgrab", env);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("test-key");
    expect(campaignsMode("tiffingrab", env).onRelay).toBe(true);
  });
});

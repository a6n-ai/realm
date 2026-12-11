import { beforeEach, describe, expect, it, vi } from "vitest";

const loadCampaigns = vi.fn(async () => ({ table: "rows" }));
vi.mock("../lib/campaigns.fns", () => ({
  loadSesQuota: async () => {
    throw new Error("request failed");
  },
  loadCampaigns: (...a: unknown[]) => (loadCampaigns as (...x: unknown[]) => unknown)(...a),
}));
let mode = { brand: "tiffin", onRelay: false, anyOn: false };
const loadCampaignsMode = vi.fn(async (_: unknown) => mode);
const mintRelayToken = vi.fn(async (_: unknown) => ({ ok: true, token: "rs_t", expiresAt: 1 }));
vi.mock("../lib/relay-embed.fns", () => ({ loadCampaignsMode: (a: unknown) => loadCampaignsMode(a), mintRelayToken: (a: unknown) => mintRelayToken(a) }));

const { Route } = await import("../routes/dashboard/notifications/campaigns/index");

type Loaded = { relay: boolean; mode: unknown; initial?: unknown; quota: Promise<unknown>; table: string };
const load = (query: object = {}) => (Route.options.loader as (args: { deps: { query: object } }) => Promise<Loaded>)({ deps: { query } });

beforeEach(() => {
  mode = { brand: "tiffin", onRelay: false, anyOn: false };
  loadCampaigns.mockClear();
});

describe("campaigns list route", () => {
  it("keeps the list when the quota request fails", async () => {
    const data = await load();
    expect(data.table).toBe("rows");
    await expect(data.quota).resolves.toBeNull();
  });

  it("with the flag off, loads today's list and marks it as the old screen", async () => {
    const data = await load({ site: "healthgrab" });
    expect(data.relay).toBe(false);
    expect(loadCampaignsMode).toHaveBeenLastCalledWith({ data: { site: "healthgrab" } });
    expect(loadCampaigns).toHaveBeenCalledWith({ data: { site: "healthgrab" } });
  });

  it("with the flag on for the brand, loads nothing from the old engine", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab" });
    expect(data.relay).toBe(true);
    expect(loadCampaigns).not.toHaveBeenCalled();
  });

  it("mints the Relay token in the loader, for the brand in the URL, so the screen needs no extra round trip", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab" });
    expect(mintRelayToken).toHaveBeenLastCalledWith({ data: { brand: "health" } });
    expect(data.initial).toEqual({ ok: true, token: "rs_t", expiresAt: 1 });
  });

  it("keeps the earlier campaigns reachable with ?legacy", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab", legacy: "1" });
    expect(data.relay).toBe(false);
    expect(data.table).toBe("rows");
  });
});

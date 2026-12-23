import { beforeEach, describe, expect, it, vi } from "vitest";

const loadCampaigns = vi.fn(async () => ({ table: "rows" }));
vi.mock("../lib/campaigns.fns", () => ({
  loadSesQuota: async () => {
    throw new Error("request failed");
  },
  loadCampaigns: (...a: unknown[]) => (loadCampaigns as (...x: unknown[]) => unknown)(...a),
}));
let mode = { brand: "tiffin", onRelay: false, anyOn: false };
const page = { rows: [{ id: "c1" }], nextCursor: null };
// What the one server call answers: the brand's mode, and the first page only when the brand is on Relay and not reading the old list.
const loadRelayCampaignsPage = vi.fn(async (_: { data: { legacy?: boolean } }) => ({ mode, list: mode.onRelay && !_.data.legacy ? page : null }));
vi.mock("../lib/relay-embed.fns", () => ({ loadRelayCampaignsPage: (a: { data: { legacy?: boolean } }) => loadRelayCampaignsPage(a) }));

const { Route } = await import("../routes/dashboard/notifications/campaigns/index");

type Loaded = { relay: boolean; mode: unknown; list?: unknown; quota: Promise<unknown>; table: string };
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
    expect(loadRelayCampaignsPage).toHaveBeenLastCalledWith({ data: { site: "healthgrab", legacy: false } });
    expect(loadCampaigns).toHaveBeenCalledWith({ data: { site: "healthgrab" } });
  });

  it("with the flag on for the brand, loads nothing from the old engine", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab" });
    expect(data.relay).toBe(true);
    expect(loadCampaigns).not.toHaveBeenCalled();
  });

  it("loads the first page of Relay campaigns in the loader, with the URL's search and status", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab", q: "launch", status: "sent", page: "2" });
    expect(loadRelayCampaignsPage).toHaveBeenLastCalledWith({ data: { site: "healthgrab", q: "launch", status: "sent", legacy: false } });
    expect(data.list).toBe(page);
  });

  it("keeps the earlier campaigns reachable with ?legacy", async () => {
    mode = { brand: "health", onRelay: true, anyOn: true };
    const data = await load({ site: "healthgrab", legacy: "1" });
    expect(data.relay).toBe(false);
    expect(data.table).toBe("rows");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const mode = { brand: "health", onRelay: true, anyOn: true, gated: true };
const loadRelayCampaignPage = vi.fn();
const loadRelayCampaignEditor = vi.fn();
vi.mock("../lib/relay-embed.fns", () => ({
  loadRelayCampaignPage: (a: unknown) => loadRelayCampaignPage(a),
  loadRelayCampaignEditor: (a: unknown) => loadRelayCampaignEditor(a),
}));
const loadCampaign = vi.fn(async (_: unknown) => ({ detail: { publicId: "old1" }, runs: [], logs: null }));
vi.mock("../lib/campaigns.fns", () => ({ loadCampaign: (a: unknown) => loadCampaign(a) }));

const view = (await import("../routes/dashboard/notifications/campaigns/$id")).Route;
const form = (await import("../routes/dashboard/notifications/campaigns/new")).Route;

const loadView = (query: object = {}) =>
  (view.options.loader as (a: { params: { id: string }; deps: { query: object } }) => Promise<Record<string, unknown>>)({ params: { id: "c1" }, deps: { query } });
const loadForm = (deps: object) => (form.options.loader as (a: { deps: object }) => Promise<Record<string, unknown>>)({ deps });

beforeEach(() => vi.clearAllMocks());

describe("campaign page route", () => {
  it("shows a Relay campaign from the one server call", async () => {
    const ready = { state: "ready", mode, campaign: { id: "c1" }, stats: { total: 1 }, lists: [] };
    loadRelayCampaignPage.mockResolvedValue(ready);
    const data = await loadView({ site: "healthgrab" });
    expect(loadRelayCampaignPage).toHaveBeenCalledWith({ data: { site: "healthgrab", id: "c1" } });
    expect(data).toMatchObject({ relay: true, page: ready });
    expect(loadCampaign).not.toHaveBeenCalled();
  });

  it("keeps an old-engine id on its old page", async () => {
    loadRelayCampaignPage.mockResolvedValue({ state: "old", mode });
    expect(await loadView()).toMatchObject({ relay: false });
    expect(loadCampaign).toHaveBeenCalled();
  });

  it("an id nobody knows is a Relay page that says so, not an old-engine lookup", async () => {
    loadRelayCampaignPage.mockResolvedValue({ state: "missing", mode });
    expect(await loadView()).toMatchObject({ relay: true, page: null });
    expect(loadCampaign).not.toHaveBeenCalled();
  });
});

describe("new campaign route", () => {
  it("sends a brand not on Relay to the list", async () => {
    loadRelayCampaignEditor.mockResolvedValue({ mode: { ...mode, onRelay: false }, campaign: null, lists: [], missing: false });
    await expect(loadForm({})).rejects.toMatchObject({ options: { to: "/dashboard/notifications/campaigns" } });
  });

  it("sends an edit of a campaign that is gone to the list", async () => {
    loadRelayCampaignEditor.mockResolvedValue({ mode, campaign: null, missing: true });
    await expect(loadForm({ edit: "gone" })).rejects.toMatchObject({ options: { to: "/dashboard/notifications/campaigns" } });
  });

  it("loads the campaign being edited", async () => {
    loadRelayCampaignEditor.mockResolvedValue({ mode, campaign: { id: "c1" }, lists: [{ id: "l1" }], missing: false });
    expect(await loadForm({ site: "healthgrab", edit: "c1" })).toMatchObject({ campaign: { id: "c1" }, lists: [{ id: "l1" }] });
    expect(loadRelayCampaignEditor).toHaveBeenCalledWith({ data: { site: "healthgrab", id: "c1" } });
  });
});

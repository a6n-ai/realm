import { describe, expect, it, vi } from "vitest";
import { campaignPage } from "./campaign-page";
import type { RelayClient } from "@/lib/relay/client";

const mode = { brand: "health" as const, onRelay: true, anyOn: true, gated: true };
const campaign = { id: "c1", name: "Spring" } as never;
const stats = { total: 1 } as never;

const deps = (over: { old?: boolean; get?: () => Promise<unknown>; stats?: () => Promise<unknown>; lists?: () => Promise<unknown> } = {}) => {
  const relay = {
    getCampaign: vi.fn(over.get ?? (async () => campaign)),
    campaignStats: vi.fn(over.stats ?? (async () => stats)),
    listSegments: vi.fn(over.lists ?? (async () => [{ id: "l1" }])),
  } as unknown as RelayClient;
  return { relay: () => relay, isOld: vi.fn(async () => over.old ?? false), client: relay };
};

describe("campaignPage", () => {
  it("asks Relay nothing when the brand is not on Relay", async () => {
    const d = deps();
    expect(await campaignPage("c1", { ...mode, onRelay: false }, d)).toEqual({ state: "off", mode: { ...mode, onRelay: false } });
    expect(d.client.getCampaign).not.toHaveBeenCalled();
  });

  it("returns the campaign and its counters", async () => {
    expect(await campaignPage("c1", mode, deps())).toEqual({ state: "ready", mode, campaign, stats, lists: [{ id: "l1" }] });
  });

  it("an id the old engine owns is old, even though Relay says not found", async () => {
    const notFound = async () => {
      throw new Error("not found");
    };
    expect((await campaignPage("c1", mode, deps({ old: true, get: notFound, stats: notFound }))).state).toBe("old");
  });

  it("an id nobody knows is missing", async () => {
    const notFound = async () => {
      throw new Error("not found");
    };
    expect((await campaignPage("c1", mode, deps({ get: notFound, stats: notFound }))).state).toBe("missing");
  });

  it("still returns the campaign when the lists cannot be read", async () => {
    const page = await campaignPage("c1", mode, deps({ lists: async () => { throw new Error("nope"); } }));
    expect(page).toMatchObject({ state: "ready", lists: undefined });
  });

  it("lets any other Relay failure through, so the route shows its error", async () => {
    await expect(campaignPage("c1", mode, deps({ get: async () => { throw new Error("unauthorized"); } }))).rejects.toThrow("unauthorized");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/runtime/cf-env", () => ({ cfEnv: () => env.current }));

import { relayRpc, setRelayClientForTests } from "@/lib/relay/client";

const input = { stream: "transactional" as const, from: "a@x.ca", to: "b@x.ca", subject: "s", html: "h", text: "t" };

describe("relayRpc", () => {
  beforeEach(() => {
    setRelayClientForTests(null);
    env.current = {};
  });

  it("calls the bound RELAY stub with RELAY_API_KEY first", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "m1", status: "queued", duplicate: false });
    env.current = { RELAY: { send }, RELAY_API_KEY: "k" };
    await expect(relayRpc().send(input)).resolves.toEqual({ messageId: "m1", status: "queued", duplicate: false });
    expect(send).toHaveBeenCalledWith("k", input);
  });

  it("lists a brand's campaigns with that brand's key", async () => {
    const listCampaigns = vi.fn().mockResolvedValue({ rows: [], nextCursor: null });
    env.current = { RELAY: { listCampaigns }, RELAY_API_KEY: "k", RELAY_API_KEY_HEALTH: "kh" };
    await relayRpc("health").listCampaigns("c1", { q: "x", status: "sent" });
    expect(listCampaigns).toHaveBeenCalledWith("kh", "c1", { q: "x", status: "sent" });
    await relayRpc("tiffin").listCampaigns();
    expect(listCampaigns).toHaveBeenLastCalledWith("k", undefined, undefined);
  });

  it("passes a campaign's reads and actions through with the brand's key first", async () => {
    const stub = Object.fromEntries(["listSegments", "getCampaign", "campaignStats", "createCampaign", "updateCampaign", "scheduleCampaign", "pauseCampaign", "resumeCampaign", "cancelCampaign"].map((m) => [m, vi.fn().mockResolvedValue({})]));
    env.current = { RELAY: stub, RELAY_API_KEY: "k", RELAY_API_KEY_HEALTH: "kh" };
    const relay = relayRpc("health");
    await relay.listSegments();
    await relay.getCampaign("c1");
    await relay.campaignStats("c1");
    await relay.createCampaign({ name: "Spring" });
    await relay.updateCampaign("c1", { subject: "Hi" });
    await relay.scheduleCampaign("c1", 1_800_000_000_000);
    await relay.pauseCampaign("c1");
    await relay.resumeCampaign("c1");
    await relay.cancelCampaign("c1");
    expect(stub.listSegments).toHaveBeenCalledWith("kh");
    expect(stub.getCampaign).toHaveBeenCalledWith("kh", "c1");
    expect(stub.campaignStats).toHaveBeenCalledWith("kh", "c1");
    expect(stub.createCampaign).toHaveBeenCalledWith("kh", { name: "Spring" });
    expect(stub.updateCampaign).toHaveBeenCalledWith("kh", "c1", { subject: "Hi" });
    expect(stub.scheduleCampaign).toHaveBeenCalledWith("kh", "c1", 1_800_000_000_000);
    for (const m of ["pauseCampaign", "resumeCampaign", "cancelCampaign"]) expect(stub[m]).toHaveBeenCalledWith("kh", "c1");
  });

  it("throws when there is no binding and no test client", () => {
    expect(() => relayRpc()).toThrow("relay binding missing");
  });

  it("returns the test client when one is set", () => {
    const fake = { send: vi.fn() } as never;
    setRelayClientForTests(fake);
    expect(relayRpc()).toBe(fake);
  });
});

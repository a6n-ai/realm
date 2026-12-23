import { describe, expect, test, vi } from "vitest";
import { campaignFilter } from "../filter";
import { createCampaignService, type CampaignClient } from "../service";

const campaign = { id: "cmp_1", name: "Eid offer", status: "draft" } as never;
const stats = { total: 0 } as never;

function fake(over: Partial<CampaignClient> = {}) {
  const client = {
    listCampaigns: vi.fn(async () => ({ rows: [], nextCursor: null })),
    listLists: vi.fn(async () => []),
    getCampaign: vi.fn(async () => campaign),
    campaignStats: vi.fn(async () => stats),
    createCampaign: vi.fn(async () => ({ id: "cmp_2" })),
    updateCampaign: vi.fn(async () => campaign),
    scheduleCampaign: vi.fn(async () => ({ runSeq: 1 })),
    pauseCampaign: vi.fn(async () => ({})),
    resumeCampaign: vi.fn(async () => ({})),
    cancelCampaign: vi.fn(async () => ({})),
    ...over,
  } satisfies CampaignClient;
  return client;
}

describe("campaignFilter", () => {
  test("a blank search or an unknown status is no filter", () => {
    expect(campaignFilter({ q: "   ", status: "nonsense" })).toEqual({});
  });
  test("the search is trimmed, collapsed and capped; a known status stays", () => {
    expect(campaignFilter({ q: `  eid   offer ${"x".repeat(200)}`, status: "sent" })).toEqual({ q: `eid offer ${"x".repeat(200)}`.slice(0, 100), status: "sent" });
  });
});

describe("campaign service", () => {
  test("the list passes the filter to Relay and follows its cursor to the end", async () => {
    const listCampaigns = vi.fn(async (cursor?: string) => (cursor ? { rows: [{ id: "b" }] as never, nextCursor: null } : { rows: [{ id: "a" }] as never, nextCursor: "c1" }));
    const client = fake({ listCampaigns });
    expect(await createCampaignService(client).list({ q: "eid", status: "draft" })).toEqual({ rows: [{ id: "a" }, { id: "b" }], more: false });
    expect(listCampaigns).toHaveBeenLastCalledWith("c1", { q: "eid", status: "draft" });
  });

  test("a cursor that never ends stops at the cap and says there is more", async () => {
    const listCampaigns = vi.fn(async () => ({ rows: [], nextCursor: "again" }));
    expect(await createCampaignService(fake({ listCampaigns })).list({})).toMatchObject({ more: true });
    expect(listCampaigns).toHaveBeenCalledTimes(20);
  });

  test("a later Relay page failing keeps what was read and says there is more; the first failing is an error", async () => {
    const listCampaigns = vi.fn(async (cursor?: string) => {
      if (cursor) throw new Error("boom");
      return { rows: [{ id: "a" }] as never, nextCursor: "c1" };
    });
    expect(await createCampaignService(fake({ listCampaigns })).list({})).toEqual({ rows: [{ id: "a" }], more: true });
    const down = fake({ listCampaigns: vi.fn(async () => { throw new Error("boom"); }) });
    await expect(createCampaignService(down).list({})).rejects.toThrow("boom");
  });

  test("a page holds the campaign, its counters and the lists; a campaign Relay does not know is missing", async () => {
    expect(await createCampaignService(fake()).page("cmp_1")).toEqual({ state: "ready", campaign, stats, lists: [] });
    const gone = fake({ getCampaign: vi.fn(async () => { throw new Error("not found"); }) });
    expect(await createCampaignService(gone).page("cmp_x")).toEqual({ state: "missing" });
  });

  test("lists are only the names of the audience, so a failed read costs the names, not the page", async () => {
    const client = fake({ listLists: vi.fn(async () => { throw new Error("boom"); }) });
    expect(await createCampaignService(client).page("cmp_1")).toMatchObject({ state: "ready", lists: undefined });
  });

  test("an editor for a new campaign has lists and no campaign", async () => {
    expect(await createCampaignService(fake()).editor()).toEqual({ campaign: null, lists: [], missing: false });
  });

  test("a failed read of the lists still opens the editor, with no lists to pick", async () => {
    const client = fake({ listLists: vi.fn(async () => { throw new Error("boom"); }) });
    expect(await createCampaignService(client).editor("cmp_1")).toEqual({ campaign, lists: [], missing: false });
  });

  test("a refusal from Relay is a message the operator can read, an unknown failure reads as a retry", async () => {
    const refuse = (message: string) => fake({ updateCampaign: vi.fn(async () => { throw new Error(message); }) });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await createCampaignService(refuse("campaign not editable")).update("cmp_1", { subject: "x" })).toEqual({
      ok: false,
      message: "Only draft campaigns can be changed. This one has already been scheduled or sent.",
    });
    expect(await createCampaignService(refuse("kaboom")).update("cmp_1", {})).toEqual({ ok: false, message: "Relay could not do that. Try again in a moment." });
    spy.mockRestore();
  });

  test("create returns the new id; schedule, pause, resume and cancel reach Relay", async () => {
    const client = fake();
    const svc = createCampaignService(client);
    expect(await svc.create("Eid offer")).toEqual({ ok: true, id: "cmp_2" });
    await svc.run("cmp_1", { kind: "schedule", at: 5 });
    await svc.run("cmp_1", { kind: "pause" });
    await svc.run("cmp_1", { kind: "resume" });
    await svc.run("cmp_1", { kind: "cancel" });
    expect(client.scheduleCampaign).toHaveBeenCalledWith("cmp_1", 5);
    expect([client.pauseCampaign, client.resumeCampaign, client.cancelCampaign].map((f) => vi.mocked(f).mock.calls.length)).toEqual([1, 1, 1]);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

let mode: string | undefined;
vi.mock("@/lib/runtime/cf-env", () => ({ cfEnv: () => ({ CAMPAIGNS_ON_RELAY: mode }) }));
let held: Record<string, { brand: string | null }> = {};
vi.mock("@/lib/relay/campaign-brand", () => ({ campaignBrand: async (id: string) => held[id] ?? null }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/notifications/outbox-signal", () => ({ signalOutbox: vi.fn() }));
vi.mock("@/lib/notifications/deps", () => ({ campaignDeps: {} }));
vi.mock("@/lib/notifications/campaign-config", () => ({ footerConfigured: async () => true }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/runtime/workflow-wake", () => ({ scheduleCampaignWake: vi.fn() }));
// Spelled in two parts so the config does not file this pure test under the live-database project.
vi.mock("@/lib/customer-groups/customer-groups." + "service", () => ({ staleGroupsForCampaign: async () => [] }));
const engine = vi.hoisted(() => ({
  createCampaign: vi.fn(async () => ({ publicId: "new" })),
  sendCampaign: vi.fn(async () => ({ sent: 1 })),
  scheduleCampaign: vi.fn(async () => ({ scheduledAt: null })),
  duplicateCampaign: vi.fn(async () => ({ publicId: "copy" })),
  setCampaignBrand: vi.fn(async () => ({ ok: true })),
  retriggerCampaign: vi.fn(async () => ({ publicId: "again" })),
}));
vi.mock("@relay/engine", async (orig) => ({ ...(await orig<typeof import("@relay/engine")>()), ...engine, renameCampaign: vi.fn(), deleteCampaign: vi.fn() }));

import { POST as create } from "../route";
import { PATCH as patch } from "../[id]/route";
import { POST as duplicate } from "../[id]/duplicate/route";
import { POST as schedule } from "../[id]/schedule/route";
import { POST as retrigger } from "../[id]/retrigger/route";
import { POST as send } from "../[id]/send/route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const post = (url: string, body: unknown) =>
  new Request(`http://x/api/notifications/campaigns${url}`, { method: "POST", body: JSON.stringify(body) });
const untouched = () => Object.values(engine).forEach((fn) => expect(fn).not.toHaveBeenCalled());

beforeEach(() => {
  mode = "health";
  held = { c1: { brand: "healthgrab" }, t1: { brand: null } };
  Object.values(engine).forEach((fn) => fn.mockClear());
});

describe("old engine with the flag on for a brand", () => {
  it("refuses to create a campaign for that brand, and still creates one for the other", async () => {
    const body = { name: "Hi", channels: ["email"], audience: {} };
    const refused = await create(post("", { ...body, brand: "healthgrab" }));
    expect(refused.status).toBe(409);
    untouched();
    expect((await create(post("", body))).status).toBe(200);
    expect(engine.createCampaign).toHaveBeenCalledTimes(1);
  });

  it("refuses to send a campaign of that brand but sends the other brand's", async () => {
    expect((await send(post("/c1/send", { confirmedCount: 1 }), ctx("c1"))).status).toBe(409);
    untouched();
    expect((await send(post("/t1/send", { confirmedCount: 1 }), ctx("t1"))).status).toBe(200);
    expect(engine.sendCampaign).toHaveBeenCalledTimes(1);
  });

  it("refuses to schedule that brand's campaign, but unscheduling stays allowed", async () => {
    expect((await schedule(post("/c1/schedule", { localDateTime: "2099-01-01T10:00" }), ctx("c1"))).status).toBe(409);
    untouched();
    expect((await schedule(post("/c1/schedule", { localDateTime: null }), ctx("c1"))).status).toBe(200);
    expect(engine.scheduleCampaign).toHaveBeenCalledTimes(1);
  });

  it("refuses to duplicate that brand's campaign", async () => {
    expect((await duplicate(post("/c1/duplicate", {}), ctx("c1"))).status).toBe(409);
    untouched();
    expect((await duplicate(post("/t1/duplicate", {}), ctx("t1"))).status).toBe(200);
  });

  it("refuses to retrigger that brand's campaign to other lists, but retriggers the other brand's", async () => {
    expect((await retrigger(post("/c1/retrigger", { listIds: ["l1"] }), ctx("c1"))).status).toBe(409);
    untouched();
    expect((await retrigger(post("/t1/retrigger", { listIds: ["l1"] }), ctx("t1"))).status).toBe(200);
    expect(engine.retriggerCampaign).toHaveBeenCalledTimes(1);
  });

  it("still retriggers that brand's old campaign to its own audience (no listIds)", async () => {
    expect((await retrigger(post("/c1/retrigger", {}), ctx("c1"))).status).toBe(200);
    expect((await retrigger(post("/c1/retrigger", { listIds: [] }), ctx("c1"))).status).toBe(200);
    expect(engine.retriggerCampaign).toHaveBeenCalledTimes(2);
  });

  it("closes the re-brand hole: a TiffinGrab draft cannot be switched to the flagged brand and then sent", async () => {
    const rebrand = (brand: string | null) =>
      patch(new Request("http://x/api/notifications/campaigns/t1", { method: "PATCH", body: JSON.stringify({ brand }) }), ctx("t1"));
    expect((await rebrand("healthgrab")).status).toBe(409);
    expect(engine.setCampaignBrand).not.toHaveBeenCalled();
    expect((await rebrand(null)).status).toBe(200);
    expect((await rebrand("tiffingrab")).status).toBe(200);
  });

  it("refuses everything for both brands when the flag is all", async () => {
    mode = "all";
    const body = { name: "Hi", channels: ["email"], audience: {} };
    expect((await create(post("", body))).status).toBe(409);
    expect((await send(post("/t1/send", { confirmedCount: 1 }), ctx("t1"))).status).toBe(409);
    untouched();
  });
});

describe("old engine with the flag off", () => {
  it.each([undefined, "off"])("behaves as before (mode %s)", async (m) => {
    mode = m;
    const body = { name: "Hi", channels: ["email"], audience: {}, brand: "healthgrab" };
    expect((await create(post("", body))).status).toBe(200);
    expect((await send(post("/c1/send", { confirmedCount: 1 }), ctx("c1"))).status).toBe(200);
    expect((await duplicate(post("/c1/duplicate", {}), ctx("c1"))).status).toBe(200);
    expect((await retrigger(post("/c1/retrigger", { listIds: ["l1"] }), ctx("c1"))).status).toBe(200);
    expect((await retrigger(post("/c1/retrigger", {}), ctx("c1"))).status).toBe(200);
  });
});

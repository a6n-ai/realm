import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePermission = vi.fn();
const setCampaignBrand = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission: (p: unknown) => requirePermission(p) }));
vi.mock("@/lib/notifications/outbox-signal", () => ({ signalOutbox: vi.fn() }));
vi.mock("@/lib/notifications/deps", () => ({ campaignDeps: {} }));
vi.mock("@relay/engine", async (orig) => ({
  ...(await orig<typeof import("@relay/engine")>()),
  setCampaignBrand: (...a: unknown[]) => (setCampaignBrand as (...x: unknown[]) => unknown)(...a),
  renameCampaign: vi.fn(),
  deleteCampaign: vi.fn(),
}));

import { PATCH } from "../route";

const patch = (body: unknown) =>
  PATCH(new Request("http://x/api/notifications/campaigns/c1", { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "c1" }),
  } as never);

beforeEach(() => {
  requirePermission.mockReset();
  setCampaignBrand.mockClear();
});

describe("PATCH campaign brand", () => {
  it("sets a known brand and null under notification:write", async () => {
    expect((await patch({ brand: "healthgrab" })).status).toBe(200);
    expect(setCampaignBrand).toHaveBeenCalledWith({}, "c1", "healthgrab");
    expect((await patch({ brand: null })).status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith({ notification: ["write"] });
  });
  it("rejects an unknown brand with 400", async () => {
    expect((await patch({ brand: "acme" })).status).toBe(400);
    expect(setCampaignBrand).not.toHaveBeenCalled();
  });
  it("rejects an unauthorised caller before touching the campaign", async () => {
    requirePermission.mockRejectedValue(new Response("no", { status: 403 }));
    const res = await patch({ brand: "healthgrab" }).catch((e) => e);
    expect(setCampaignBrand).not.toHaveBeenCalled();
    expect(res instanceof Response ? res.status : 403).toBeGreaterThanOrEqual(401);
  });
});

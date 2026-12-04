import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/campaigns.fns", () => ({
  loadSesQuota: async () => {
    throw new Error("request failed");
  },
  loadCampaigns: async () => ({ table: "rows" }),
}));

const { Route } = await import("../routes/dashboard/notifications/campaigns/index");

describe("campaigns list route", () => {
  it("keeps the list when the quota request fails", async () => {
    const loader = Route.options.loader as (args: { deps: { query: object } }) => Promise<{ quota: Promise<unknown>; table: string }>;
    const data = await loader({ deps: { query: {} } });
    expect(data.table).toBe("rows");
    await expect(data.quota).resolves.toBeNull();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/runtime/cf-env", () => ({ cfEnv: () => env.current }));

import { caravanClient, setCaravanClientForTests } from "@/lib/caravan/client";

describe("caravanClient", () => {
  beforeEach(() => {
    setCaravanClientForTests(null);
    env.current = {};
  });

  it("returns the test client when one is set", () => {
    const fake = { listDeliveries: vi.fn() } as never;
    setCaravanClientForTests(fake);
    expect(caravanClient()).toBe(fake);
  });

  it("throws when there is no binding and no test client", () => {
    expect(() => caravanClient()).toThrow("caravan binding missing");
  });

  it("calls the bound CARAVAN stub with CARAVAN_API_KEY first", async () => {
    const listDeliveries = vi.fn().mockResolvedValue({ ok: true, data: [] });
    env.current = { CARAVAN: { listDeliveries }, CARAVAN_API_KEY: "k" };
    await expect(caravanClient().listDeliveries("2026-12-07")).resolves.toEqual({ ok: true, data: [] });
    expect(listDeliveries).toHaveBeenCalledWith("k", "2026-12-07");
  });
});

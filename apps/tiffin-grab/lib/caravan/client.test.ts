import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const config = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/runtime/cf-env", () => ({ cfEnv: () => env.current }));
vi.mock("@/lib/wire/config-modules.d1", () => {
  const store = { get: async () => config.current, set: async (next: Record<string, unknown>) => void (config.current = next) };
  return { integrationsKeyStore: () => store, integrationsConfigReadStore: store };
});

import { generateKeyB64 } from "@foundry/commons/secret-box";
import { caravanClient, setCaravanClientForTests } from "@/lib/caravan/client";
import { assertCaravanConnected, caravanConnection } from "@/lib/caravan/connection";

const NOT_CONNECTED = "Caravan is not connected. Add it in Settings > Integrations.";

describe("caravanClient", () => {
  beforeEach(() => {
    setCaravanClientForTests(null);
    env.current = {};
    config.current = {};
    vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", generateKeyB64());
  });

  it("returns the test client when one is set", async () => {
    const fake = { listDeliveries: vi.fn() } as never;
    setCaravanClientForTests(fake);
    expect(await caravanClient()).toBe(fake);
  });

  it("refuses when Caravan is not connected", async () => {
    await expect(caravanClient()).rejects.toThrow(NOT_CONNECTED);
    await expect(assertCaravanConnected()).rejects.toThrow(NOT_CONNECTED);
  });

  it("calls the bound CARAVAN stub with the stored key", async () => {
    const listDeliveries = vi.fn().mockResolvedValue({ ok: true, data: [] });
    env.current = { CARAVAN: { listDeliveries, getSchema: async () => ({ ok: true, data: { version: 1, schema: {} } }) } };
    config.current = { caravan: { installed: true } };
    await caravanConnection.connect("cvn_stored");

    await expect((await caravanClient()).listDeliveries("2026-12-07")).resolves.toEqual({ ok: true, data: [] });
    expect(listDeliveries).toHaveBeenCalledWith("cvn_stored", "2026-12-07");
    await expect(assertCaravanConnected()).resolves.toBeUndefined();
  });
});

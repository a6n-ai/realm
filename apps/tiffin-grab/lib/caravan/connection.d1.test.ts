import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { getIntegrationsConfigFresh, integrationsKeyStore, setIntegrationsConfig } from "@/lib/payments/integrations-config.d1";

let h: Awaited<ReturnType<typeof openD1>>;
vi.mock("@/db/d1/client", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/services/session-user.d1", () => ({ currentUserId: async () => null }));

beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("caravanDeps.store", () => {
  it("writes only the caravan key, so a stale read cannot undo another integration's change", async () => {
    await setIntegrationsConfig(h.db, { clover: { installed: true } } as never, null);
    const { caravanDeps } = await import("./connection");

    const stale = (await caravanDeps.store.get()) as Record<string, unknown>;
    await integrationsKeyStore(h.db, "clover").set({ clover: { installed: false } } as never);
    await caravanDeps.store.set({ ...stale, caravan: { installed: true } } as never);

    const cfg = (await getIntegrationsConfigFresh(h.db)) as Record<string, { installed: boolean }>;
    expect(cfg.clover.installed).toBe(false);
    expect(cfg.caravan.installed).toBe(true);
  });
});

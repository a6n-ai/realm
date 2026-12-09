import { beforeEach, describe, expect, it, vi } from "vitest";

// With OptimoRoute off, nothing may reach its API or its DB bookkeeping.
const h = vi.hoisted(() => ({
  installed: false,
  dbSelect: vi.fn(),
  acquireLease: vi.fn(async () => true),
  deleteOrder: vi.fn(),
  pushOneDelivery: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/db/client", () => ({ db: { select: h.dbSelect, update: h.dbSelect } }));
vi.mock("@/lib/payments/integrations-config", () => ({
  isInstalled: async () => h.installed,
  getIntegrationsConfig: async () => ({}),
  integrationsConfigStore: { get: async () => ({}), set: async () => {} },
  integrationsConfigReadStore: { get: async () => ({}), set: async () => {} },
}));
vi.mock("@/lib/runtime/lease", () => ({
  acquireLease: h.acquireLease,
  renewLease: async () => false,
  readLeaseValue: async () => null,
  writeLeaseValue: async () => {},
}));
vi.mock("../client", async (orig) => ({ ...(await orig<object>()), deleteOrder: h.deleteOrder }));
vi.mock("../push", () => ({ pushOneDelivery: h.pushOneDelivery }));
const fetchSpy = vi.fn();
vi.stubGlobal("fetch", fetchSpy);

const { pollOnce } = await import("../events");
const { removeStopsBestEffort, refreshStopBestEffort, restoreStopsBestEffort } = await import("../stops");
const { assertOptimoInstalled } = await import("../config");
const { getRoutes, OptimoRouteError } = await import("../client");

beforeEach(() => {
  h.installed = false;
  vi.clearAllMocks();
});

describe("OptimoRoute not installed", () => {
  it("client throws and never fetches", async () => {
    await expect(getRoutes("2026-12-09")).rejects.toBeInstanceOf(OptimoRouteError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("pollOnce returns off without taking the lease or fetching", async () => {
    expect(await pollOnce()).toBe("off");
    expect(h.acquireLease).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("removeStopsBestEffort makes no call and reports nothing failed", async () => {
    const out = await removeStopsBestEffort([{ publicId: "dlv_1", routeSyncedAt: 1 }]);
    expect(out).toEqual({ removed: [], failed: [] });
    expect(h.deleteOrder).not.toHaveBeenCalled();
    expect(h.dbSelect).not.toHaveBeenCalled();
  });

  it("refresh and restore touch neither the DB nor OptimoRoute", async () => {
    await refreshStopBestEffort(1n);
    await restoreStopsBestEffort(1n, ["2026-12-10"], null);
    expect(h.dbSelect).not.toHaveBeenCalled();
    expect(h.pushOneDelivery).not.toHaveBeenCalled();
  });

  it("assertOptimoInstalled throws a message the UI can show", async () => {
    await expect(assertOptimoInstalled()).rejects.toThrow(/not installed/i);
    h.installed = true;
    await expect(assertOptimoInstalled()).resolves.toBeUndefined();
  });
});

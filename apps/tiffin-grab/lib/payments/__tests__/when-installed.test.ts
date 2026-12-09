import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ cfg: {} as Record<string, unknown>, reads: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@foundry/database", () => ({ UpdatableRepository: class {} }));
vi.mock("@/db/client", () => ({
  db: { select: () => ({ from: () => ({ limit: async () => (h.reads++, [{ cfg: h.cfg }]) }) }) },
}));
vi.mock("@/lib/cache", () => {
  const m = new Map<string, unknown>();
  const cache = () => ({
    getOrSet: async (k: string, f: () => Promise<unknown>) => {
      if (!m.has(k)) m.set(k, await f());
      return m.get(k);
    },
    evictAll: async () => m.clear(),
  });
  return { sharedCache: cache, configCache: cache };
});
vi.mock("@/lib/services/session-service", () => ({ SessionUpdatableService: class {} }));

const { whenInstalled, isInstalled } = await import("@/lib/payments/integrations-config");
const { configCache } = await import("@/lib/cache");

beforeEach(() => configCache("app-settings").evictAll());

describe("whenInstalled", () => {
  it("skips fn when key missing", async () => {
    h.cfg = {};
    const fn = vi.fn(async () => "on");
    expect(await whenInstalled("optimoroute", fn, "off")).toBe("off");
    expect(fn).not.toHaveBeenCalled();
  });

  it("skips fn when installed is false", async () => {
    h.cfg = { optimoroute: { installed: false } };
    const fn = vi.fn(async () => "on");
    expect(await isInstalled("optimoroute")).toBe(false);
    expect(await whenInstalled("optimoroute", fn, "off")).toBe("off");
    expect(fn).not.toHaveBeenCalled();
  });

  it("runs fn when installed, reading the config once", async () => {
    h.cfg = { optimoroute: { installed: true } };
    const before = h.reads;
    const fn = vi.fn(async () => "on");
    expect(await whenInstalled("optimoroute", fn, "off")).toBe("on");
    expect(await whenInstalled("optimoroute", fn, "off")).toBe("on");
    expect(h.reads - before).toBeLessThanOrEqual(1);
  });
});

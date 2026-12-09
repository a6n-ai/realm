import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const can = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ can }));
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => null }));
vi.mock("@/lib/deliveries/holidays.service", () => ({ holidaysOn: async () => [] }));
const status = vi.hoisted(() => ({ installed: true }));
vi.mock("@/lib/optimoroute/config", () => ({ getOptimoRouteStatus: async () => ({ installed: status.installed, hasApiKey: true }) }));
const row = { orderNo: "dlv_1", phone: "+16475550001" };
vi.mock("@/lib/optimoroute/drivers", () => ({ buildDispatchRows: async () => [row], listKnownDrivers: async () => [] }));
vi.mock("@/lib/optimoroute/ledger", () => ({ buildDayLedger: async () => ({ rows: [row], counts: {}, labelsCount: 1 }) }));

const loaders = await import("../lib/dispatch.fns");
const call = (fn: unknown) => (fn as (args: { data: { date?: string } }) => Promise<unknown>)({ data: { date: "2026-12-17" } });

beforeEach(() => {
  can.mockReset();
  status.installed = true;
});

describe("dispatch loaders", () => {
  it.each(["loadDispatchDay", "loadDispatchDrivers"] as const)("%s sends no phone to a viewer without customer:read", async (name) => {
    can.mockResolvedValue(false);
    const out = JSON.stringify(await call(loaders[name]));
    expect(can).toHaveBeenCalledWith({ customer: ["read"] });
    expect(out).toContain("dlv_1");
    expect(out).not.toContain("5550001");
  });
  it.each(["loadDispatchDay", "loadDispatchDrivers"] as const)("%s keeps phones for a viewer with customer:read", async (name) => {
    can.mockResolvedValue(true);
    expect(JSON.stringify(await call(loaders[name]))).toContain("5550001");
  });
});

describe("dispatch loader with OptimoRoute off", () => {
  it("is unconfigured and builds no ledger", async () => {
    status.installed = false;
    can.mockResolvedValue(true);
    expect(await call(loaders.loadDispatchDay)).toMatchObject({ state: "unconfigured" });
  });
});

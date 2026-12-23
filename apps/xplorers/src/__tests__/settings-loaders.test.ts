import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: (v: (raw: unknown) => unknown) => ({ handler: (fn: (a: { data: unknown }) => unknown) => ({ data: v, fn }) }), handler: (fn: unknown) => ({ fn }) };
  return { createServerFn: () => chain };
});
const calls: string[] = [];
vi.mock("../lib/guarded", () => ({
  guard: vi.fn(async (permission: Record<string, string[]>) => {
    calls.push(`guard ${Object.entries(permission).map(([k, v]) => `${k}:${v.join(",")}`).join(" ")}`);
  }),
  guardAdmin: vi.fn(async () => void calls.push("guardAdmin")),
}));
const data = (name: string) => vi.fn(async (..._args: unknown[]) => { calls.push(name); return { name }; });
const generalPageData = data("generalPageData");
const pricingPageData = data("pricingPageData");
const personalizationPageData = data("personalizationPageData");
const integrationsPageData = data("integrationsPageData");
const paymentsShellPageData = data("paymentsShellPageData");
const paymentMethodPageData = data("paymentMethodPageData");
vi.mock("@/lib/settings/settings.page-data", () => ({ generalPageData, pricingPageData, personalizationPageData, integrationsPageData, paymentsShellPageData, paymentMethodPageData }));
const usersPageData = data("usersPageData");
vi.mock("@/lib/settings/users.page-data", () => ({ usersPageData }));

const settings = await import("../lib/settings.fns");
const run = (fn: unknown, input?: unknown) => (fn as { fn: (args: { data: unknown }) => Promise<unknown> }).fn({ data: input });

// The Next layout of /dashboard/settings (and of its payments area) asked for the admin role before every page.
const LOADERS = [
  ["checkSettingsAccess", settings.checkSettingsAccess, undefined, ["guardAdmin"], null],
  ["loadSettingsGeneral", settings.loadSettingsGeneral, undefined, ["guardAdmin"], generalPageData],
  ["loadSettingsPricing", settings.loadSettingsPricing, undefined, ["guardAdmin"], pricingPageData],
  ["loadSettingsPersonalization", settings.loadSettingsPersonalization, undefined, ["guardAdmin"], personalizationPageData],
  ["loadSettingsIntegrations", settings.loadSettingsIntegrations, undefined, ["guardAdmin"], integrationsPageData],
  ["loadSettingsUsers", settings.loadSettingsUsers, {}, ["guardAdmin", "guard user:list"], usersPageData],
  ["checkPaymentsSettingsAccess", settings.checkPaymentsSettingsAccess, undefined, ["guardAdmin"], null],
  ["loadPaymentsSettingsShell", settings.loadPaymentsSettingsShell, undefined, ["guardAdmin"], paymentsShellPageData],
  ["loadPaymentMethod", settings.loadPaymentMethod, "cash", ["guardAdmin"], paymentMethodPageData],
] as const;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("settings loaders", () => {
  it.each(LOADERS)("%s asks for its permission first, then loads", async (name, fn, input, gate, load) => {
    await run(fn, input);
    expect(calls.slice(0, gate.length), name).toEqual(gate);
    if (load) expect(load).toHaveBeenCalled();
  });

  it("no page data runs when the guard throws", async () => {
    const { guardAdmin } = await import("../lib/guarded");
    vi.mocked(guardAdmin).mockRejectedValue(new Error("Forbidden"));
    for (const [, fn, input] of LOADERS) await expect(run(fn, input)).rejects.toThrow("Forbidden");
    for (const load of [generalPageData, pricingPageData, personalizationPageData, integrationsPageData, paymentsShellPageData, paymentMethodPageData, usersPageData]) {
      expect(load).not.toHaveBeenCalled();
    }
    vi.mocked(guardAdmin).mockImplementation(async () => void calls.push("guardAdmin"));
  });

  it("the method id and the users search are narrowed", () => {
    const narrow = (fn: unknown, raw: unknown) => (fn as { data: (raw: unknown) => unknown }).data(raw);
    expect(narrow(settings.loadPaymentMethod, "etransfer")).toBe("etransfer");
    expect(() => narrow(settings.loadPaymentMethod, 7)).toThrow("Bad request");
    expect(narrow(settings.loadSettingsUsers, { role: "user", q: "x", evil: "y", status: "z" })).toEqual({ role: "user", q: "x" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNotFound } from "@tanstack/react-router";

const SECRET = "sk_live_FIXTURE_SECRET_VALUE";
const getPaymentConfig = vi.hoisted(() => vi.fn());
const getIntegrationsConfig = vi.hoisted(() => vi.fn());
const resolveStatuses = vi.hoisted(() => vi.fn());

vi.mock("@/lib/services/app-settings.service", () => ({
  ensurePaymentCatalog: getPaymentConfig,
  getIntegrationsConfig,
  getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }),
  getDefaultPrices: async () => ({ 60: 20 }),
}));
vi.mock("@foundry/crm/server", () => ({ resolveStatuses }));
vi.mock("@/lib/plugins.server", () => ({ PLUGINS: [{ id: "payments" }] }));
vi.mock("@/lib/services/personalization.service", () => ({ personalizationService: { listAdmin: async () => [{ publicId: "q1", prompt: "Age?", type: "text", options: [], sortOrder: 0, required: false, active: true }] } }));

const data = await import("../settings.page-data");

// A stored config that picked up credential-shaped fields: nothing of them may reach the browser.
const tainted = {
  defaultMethodId: "cash",
  apiKey: SECRET,
  methods: [
    { id: "cash", kind: "manual", enabled: true, label: "Cash", taxes: [{ name: "GST", ratePct: 9, token: SECRET }], secret: SECRET },
    { id: "etransfer", kind: "manual", enabled: false, label: "e-Transfer", payeeHandle: "pay@x.io", instructions: "Send it", requireProof: true, taxes: [], password: SECRET, accessToken: SECRET },
  ],
};

const SECRET_KEY = /secret|token|api[-_]?key|password|credential/i;
function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]);
  return [];
}
const expectNoSecrets = (out: unknown) => {
  expect(JSON.stringify(out)).not.toContain(SECRET);
  expect(keysOf(out).filter((k) => SECRET_KEY.test(k))).toEqual([]);
};

beforeEach(() => {
  getPaymentConfig.mockReset().mockResolvedValue(tainted);
  getIntegrationsConfig.mockReset().mockResolvedValue({ payments: { installed: true, accessToken: SECRET } });
  resolveStatuses.mockReset().mockResolvedValue({ payments: { installed: true, statusLabel: "Active", accessToken: SECRET, apiKey: SECRET } });
});

describe("payment method settings", () => {
  it("an unknown method id is not found", async () => {
    await expect(data.paymentMethodPageData("stripe")).rejects.toSatisfy(isNotFound);
  });

  it("a catalog id missing from the stored config is not found", async () => {
    getPaymentConfig.mockResolvedValue({ methods: [tainted.methods[0]] });
    await expect(data.paymentMethodPageData("etransfer")).rejects.toSatisfy(isNotFound);
  });

  it("returns the rendered method fields and no credential-shaped field", async () => {
    const out = await data.paymentMethodPageData("etransfer");
    expect(out.activeMethodId).toBe("etransfer");
    expect(out.config.methods.map((m) => m.id)).toEqual(["cash", "etransfer"]);
    expect(out.config.methods[1]).toEqual({ id: "etransfer", kind: "manual", enabled: false, label: "e-Transfer", payeeHandle: "pay@x.io", instructions: "Send it", requireProof: true, taxes: [] });
    expectNoSecrets(out);
  });
});

describe("integrations and the payments shell", () => {
  it("integrations return only installed and a label", async () => {
    const out = await data.integrationsPageData();
    expect(out.statuses).toEqual({ payments: { installed: true, statusLabel: "Active" } });
    expectNoSecrets(out);
  });

  it("the payments shell returns only whether the plugin is active", async () => {
    const out = await data.paymentsShellPageData();
    expect(out).toEqual({ active: true });
    expectNoSecrets(out);
  });
});

describe("other settings pages", () => {
  it("general, pricing and personalization return their plain data", async () => {
    expect(await data.generalPageData()).toEqual({ timezone: "Asia/Singapore", currency: "SGD" });
    expect(await data.pricingPageData()).toEqual({ prices: { 60: 20 }, currency: "SGD" });
    expect((await data.personalizationPageData()).questions).toHaveLength(1);
  });
});

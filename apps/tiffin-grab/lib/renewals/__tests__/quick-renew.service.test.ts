import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ where: vi.fn(), stripe: vi.fn(), methods: vi.fn() }));
vi.mock("@/db/client", () => ({ db: { select: () => ({ from: () => ({ where: (c: unknown) => { m.where(c); return { limit: async () => [{ publicId: "ord_9" }] }; } }) }) } }));
vi.mock("@/lib/payments/stripe", () => ({ stripeMethodAvailable: m.stripe }));
vi.mock("@/lib/payments/payment-config", () => ({ getPaymentConfig: async () => ({}) }));
vi.mock("@/lib/payments/integrations-config", () => ({
  integrationsConfigStore: { get: async () => ({}), set: async () => {} },
  integrationsConfigReadStore: { get: async () => ({}), set: async () => {} },
}));
vi.mock("@foundry/payments", () => ({ enabledMethods: () => m.methods() }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => null }));
vi.mock("server-only", () => ({}));

import { PgDialect } from "drizzle-orm/pg-core";
const { pickRenewSource, findUnpaidRenewal, findUnpaidRenewalForOwner, defaultPaymentMethodId, sourceColumns } = await import("../quick-renew.service");
const { orders } = await import("@/db/schema");
const sqlOf = (c: unknown) => new PgDialect().sqlToQuery(c as never);

const row = (status: string, endDate: string | null, trialLength: number | null = null) => ({ status, endDate, trialLength });

describe("sourceColumns", () => {
  it("the renewal source selects the ordering and the split", () => {
    expect(sourceColumns.ordering).toBe(orders.ordering);
    expect(sourceColumns.unitsPerDelivery).toBe(orders.unitsPerDelivery);
  });
});

describe("pickRenewSource with a template", () => {
  const indian = { status: "active", trialLength: null, endDate: "2027-01-10", planType: "tiffin" as const };
  const meal = { status: "active", trialLength: null, endDate: "2027-02-01", planType: "healthy" as const };
  it("keeps the page's template", () => {
    expect(pickRenewSource([indian, meal], "tiffin")).toBe(indian);
    expect(pickRenewSource([indian, meal], "healthy")).toBe(meal);
    expect(pickRenewSource([indian, meal])).toBe(meal);
    expect(pickRenewSource([indian], "healthy")).toBeNull();
  });
  it("the source selects the plan's template", () => {
    expect(sourceColumns.planType).toBeDefined();
  });
});

describe("pickRenewSource", () => {
  it("ignores cancelled, waitlisted, pending and trial rows", () => {
    const rows = [row("cancelled", "2026-12-01"), row("waitlisted", "2026-12-02"), row("pending", "2026-12-03"), row("active", "2026-12-04", 3)];
    expect(pickRenewSource(rows)).toBeNull();
  });

  it("prefers the plan that ends last", () => {
    const running = row("active", "2026-11-01");
    const queued = row("active", "2026-11-29");
    expect(pickRenewSource([running, queued])).toBe(queued);
  });

  it("returns null with no rows", () => {
    expect(pickRenewSource([])).toBeNull();
  });
});

describe("findUnpaidRenewal", () => {
  it("scopes to the organization and skips the source order when given one", async () => {
    await findUnpaidRenewal({ userId: 1n, organizationId: "org_1", publicId: "ord_1", startDate: "2026-11-01" });
    const q = sqlOf(m.where.mock.calls.at(-1)![0]);
    expect(q.sql).toContain('"organization_id" = $');
    expect(q.params).toContain("org_1");
    expect(q.params).toContain("ord_1");
  });

  it("staff order with no org still filters on null org", async () => {
    await findUnpaidRenewal({ userId: 1n, organizationId: null });
    expect(sqlOf(m.where.mock.calls.at(-1)![0]).sql).toContain('"organization_id" is null');
  });

  it("customer form: owner only, no org or source-order conditions", async () => {
    await findUnpaidRenewalForOwner(1n);
    const q = sqlOf(m.where.mock.calls.at(-1)![0]);
    expect(q.sql).not.toContain("organization_id");
    expect(q.sql).not.toContain("<>");
    expect(q.params).toContain(1n);
  });

  it("is null without an owner", async () => {
    expect(await findUnpaidRenewal({ userId: null, organizationId: "org_1" })).toBeNull();
  });
});

describe("defaultPaymentMethodId", () => {
  it("is stripe when live, else the source method if enabled, else the first enabled", async () => {
    m.methods.mockReturnValue([{ id: "cash" }, { id: "etransfer" }]);
    m.stripe.mockResolvedValue(true);
    expect(await defaultPaymentMethodId("etransfer")).toBe("stripe");
    m.stripe.mockResolvedValue(false);
    expect(await defaultPaymentMethodId("etransfer")).toBe("etransfer");
    expect(await defaultPaymentMethodId("gone")).toBe("cash");
    expect(await defaultPaymentMethodId(null)).toBe("cash");
  });
});

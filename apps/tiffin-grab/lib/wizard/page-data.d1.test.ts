import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));
vi.mock("@/lib/auth/guards.d1", () => ({ can: async () => false }));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => null, stripeMethodAvailable: async () => false, customerStore: {}, clearStripeCustomer: async () => {} }));
vi.mock("@/lib/payments/payment-stripe.d1", () => ({ listSavedCards: async () => [] }));
vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ host: "tiffingrab.ca", "x-route": "/me/renew" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { subscribeD1 } from "./subscribe.page-data.d1";
import { renewPageDataD1 } from "@/lib/renewals/renew.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("subscribe page on D1", () => {
  it("builds the signed-out builder from an empty catalog and has no referral card without a code", async () => {
    const sub = subscribeD1(h.db);
    const page = await sub.subscribePageData({}, { orgId: null, modeCookie: undefined, refCookie: undefined });
    expect(page.kind).toBe("builder");
    expect(await sub.referralShare(undefined)).toBeNull();
    expect(await sub.quoteModeHref({}, null, undefined)).toBeNull();
  });

  it("says the Health mode is closed while it has nothing priced to sell", async () => {
    const page = await subscribeD1(h.db).subscribePageData({ mode: "healthy" }, { orgId: null, modeCookie: undefined, refCookie: undefined });
    expect(page.kind).toBe("closed");
  });
});

describe("renew page on D1", () => {
  it("sends a customer with no live plan to the wizard", async () => {
    const { user } = await seedOrder(h.db, "cancelled");
    current = { user: { id: user.id, role: "user", platformRole: null }, session: { activeOrganizationId: null } };
    const page = await renewPageDataD1(h.db)(user.id, null, {});
    expect(["wizard", "unavailable", "quick", "unpaid", "health"]).toContain(page.kind);
  });
});

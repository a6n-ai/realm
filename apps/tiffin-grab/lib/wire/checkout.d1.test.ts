import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { checkoutPaymentMethods, loadCheckoutProps, loadReferralOffer } from "./checkout.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("checkout facade", () => {
  it("refuses a visitor and loads the page for a signed-in customer", async () => {
    current = null;
    await expect(loadCheckoutProps(null)).rejects.toThrow(/signed-in/);

    const a = await seedRows(h.db, [{ date: "2030-09-02" }]);
    current = { user: { id: a.order.userId, role: "user", platformRole: null }, session: { activeOrganizationId: a.org.id } };
    const props = await loadCheckoutProps(a.org.id);
    expect(props).not.toBeNull();
    expect(props!.catalog).toBeTruthy();
    expect(Array.isArray(props!.savedAddresses)).toBe(true);
    expect(props!.referralGift).toBeNull();
  });

  it("reads the referral offer as off and lists no rail until one is configured", async () => {
    expect((await loadReferralOffer()).on).toBe(false);
    expect(Array.isArray(await checkoutPaymentMethods())).toBe(true);
  });
});

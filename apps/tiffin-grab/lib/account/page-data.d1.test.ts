import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";

vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => null }));
vi.mock("@/lib/wire/realtime.d1", () => ({ mintRealtimeTokens: async () => ({}) }));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => null, stripeMethodAvailable: async () => false, customerStore: {}, clearStripeCustomer: async () => {} }));
vi.mock("@/lib/payments/payment-stripe.d1", () => ({ listSavedCards: async () => [] }));
vi.mock("@/lib/auth/guards.d1", () => ({ can: async () => false }));

import { accountPageDataD1 } from "./account.page-data.d1";
import { activatePageDataD1 } from "./activate.page-data.d1";
import { customerShellDataD1 } from "./customer-shell.page-data.d1";
import { funnelShellDataD1 } from "./funnel-shell.page-data.d1";
import { referPageDataD1 } from "./refer.page-data.d1";
import { payPageDataD1 } from "@/lib/payments/pay.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});

const cookies = { get: () => undefined } as never;

describe("customer pages on D1", () => {
  it("builds the shell with the customer's modes and no switch for one", async () => {
    const { order, user } = await seedOrder(h.db, "active");
    const shell = await customerShellDataD1(h.db, { id: user.id, name: "Ann", image: null }, { host: "tiffingrab.ca", cookies }, null);
    expect(shell).toMatchObject({ userPublicId: user.id, coinBalance: 0, userName: "Ann" });
    expect(shell.showModeSwitch).toBe(false);
    expect(order.status).toBe("active");
  });

  it("reads the funnel shell from settings", async () => {
    const out = await funnelShellDataD1(h.db, { host: "tiffingrab.ca", cookies, route: "/subscribe" });
    expect(out.currency).toBeTruthy();
    expect(out.timezone).toBeTruthy();
  });

  it("makes a referral code on first visit and shows a zero wallet", async () => {
    const { user } = await seedOrder(h.db);
    const page = await referPageDataD1(h.db, user.id);
    expect(page.summary.code).toBeTruthy();
    expect(page.wallet.coins).toBe(0);
  });

  it("knows a PIN is set even though the user read strips it", async () => {
    const { user } = await seedOrder(h.db);
    const base = { ...user, pinHash: null } as never;
    expect((await accountPageDataD1(h.db, base, "user" as never, undefined, null)).user.hasPin).toBe(false);
    await h.db.update(s.users).set({ pinHash: "hash" } as never).where(eq(s.users.id, user.id));
    const { pinHash: _p, ...stripped } = user as Record<string, unknown>;
    expect((await accountPageDataD1(h.db, stripped as never, "user" as never, undefined, null)).user.hasPin).toBe(true);
  });

  it("shows an activation only to its owner and says pay while the payment is unpaid", async () => {
    const { order, org, user } = await seedOrder(h.db, "pending");
    const [pay] = await h.db.insert(s.payments).values({ orderId: order.id, organizationId: org.id, method: "etransfer", status: "awaiting_payment", amount: "50.00" } as never).returning();
    const owner = { user: { id: user.id, role: "user" } };
    const stranger = { user: { id: "someone-else", role: "user" } };
    expect(await activatePageDataD1(h.db, order.deploymentId, stranger)).toBeNull();
    expect(await activatePageDataD1(h.db, "missing", owner)).toBeNull();
    const mine = await activatePageDataD1(h.db, order.deploymentId, owner);
    expect(mine?.state).toBe("pay");
    expect(pay).toBeTruthy();
  });

  it("serves the card page only for the owner's payment and carries the amount in cents", async () => {
    const { order, org, user } = await seedOrder(h.db, "pending");
    const [pay] = await h.db.insert(s.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "50.00" } as never).returning();
    expect(await payPageDataD1(h.db, "someone-else", pay!.id, false)).toBeNull();
    const mine = await payPageDataD1(h.db, user.id, pay!.id, false);
    expect(mine).toMatchObject({ paymentId: pay!.id, amountCents: 5000, total: 50, closed: null });
  });
});

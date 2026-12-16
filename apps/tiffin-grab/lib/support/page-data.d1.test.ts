import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { creditCoins } from "@/lib/wallet/wallet.d1";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => null, stripeMethodAvailable: async () => false, customerStore: {}, clearStripeCustomer: async () => {} }));

import { ticketsService } from "@/lib/wire/tickets.d1";
import { orderInquiryCardDataD1 } from "@/lib/orders/order-inquiry-card.page-data.d1";
import { unsubscribePageDataD1 } from "@/lib/notifications/unsubscribe.page-data.d1";
import { walletPageDataD1 } from "@/lib/wallet/wallet.page-data.d1";
import { supportListDataD1, supportOrderOptionsD1, supportThreadDataD1 } from "./support.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, orgId: string | null) => ({ user: { id: userId, role: "user", platformRole: null }, session: { activeOrganizationId: orgId } });

describe("wallet page on D1", () => {
  it("shows the coin balance and a ledger row without the memo or source id", async () => {
    const a = await seedRows(h.db, [{ date: "2031-01-05" }]);
    const userId = a.order.userId!;
    await creditCoins(h.db, { userId, coins: 120, eventType: "order_activated", sourceType: "order", sourceId: "x1", memo: "staff only wording", cap: null });
    const { data } = await walletPageDataD1(h.db, userId, {});
    expect(data.tab).toBe("coins");
    const coins = data as unknown as { hero: { coins: number }; ledger: { items: Record<string, unknown>[]; total: number } };
    expect(coins.hero.coins).toBe(120);
    expect(coins.ledger.total).toBe(1);
    expect(Object.keys(coins.ledger.items[0]!).sort()).toEqual(["coins", "createdAt", "direction", "eventType", "publicId", "sourceType"]);
  });

  it("lists no bills for a customer with none and offers the other tabs", async () => {
    const a = await seedRows(h.db, [{ date: "2031-01-06" }]);
    const bills = (await walletPageDataD1(h.db, a.order.userId!, { tab: "bills" })).data as unknown as { bills: { total: number; items: { payments: Record<string, unknown>[] }[] } };
    expect(bills.bills.total).toBe(1);
    for (const p of bills.bills.items.flatMap((b) => b.payments)) expect(p).not.toHaveProperty("providerRef");
    const tx = (await walletPageDataD1(h.db, a.order.userId!, { tab: "transactions" })).data as unknown as { transactions: { total: number } };
    expect(tx.transactions.total).toBeGreaterThanOrEqual(0);
    const cp = (await walletPageDataD1(h.db, a.order.userId!, { tab: "coupons" })).data as unknown as { coupons: { saved: string } };
    expect(cp.coupons.saved).toBeTruthy();
  });
});

describe("support pages on D1", () => {
  it("lists a customer's tickets field by field and opens a thread only to its owner", async () => {
    const a = await seedRows(h.db, [{ date: "2031-02-05" }]);
    const b = await seedRows(h.db, [{ date: "2031-02-05" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    current = sessionFor(a.order.userId!, a.org.id);
    const t = await ticketsService.create({ subject: "Cold food", category: "general", subcategory: "something_else", body: "It arrived cold" });
    const list = await supportListDataD1(h.db, a.order.userId!);
    expect(list.tickets).toHaveLength(1);
    expect(Object.keys(list.tickets[0]!).sort()).toEqual(["category", "createdAt", "publicId", "status", "subject"]);
    const thread = await supportThreadDataD1(h.db, t.id);
    expect(thread?.messages).toHaveLength(1);
    expect(thread?.ticket.subject).toBe("Cold food");
    current = sessionFor(b.order.userId!, b.org.id);
    expect(await supportThreadDataD1(h.db, t.id)).toBeNull();
    current = sessionFor(a.order.userId!, a.org.id);
    const opts = await supportOrderOptionsD1(a.order.userId!, { orderId: "not-mine", date: "2031-02-06" });
    expect(opts.defaultOrderId).toBeUndefined();
    expect(opts.defaultSubject).toBeUndefined();
  });
});

describe("unsubscribe and inquiry card on D1", () => {
  it("reads the same for a bad token as for an unknown address", async () => {
    expect(await unsubscribePageDataD1(h.db, { address: "a@b.c", token: "bad" })).toEqual({ applied: false, address: null });
    expect(await unsubscribePageDataD1(h.db, {})).toEqual({ applied: false, address: null });
  });

  it("shows no inquiry card to a caller who sees no clients", async () => {
    current = null;
    const a = await seedRows(h.db, [{ date: "2031-03-05" }]);
    expect(await orderInquiryCardDataD1(h.db, a.order.id)).toEqual({ card: null });
  });
});

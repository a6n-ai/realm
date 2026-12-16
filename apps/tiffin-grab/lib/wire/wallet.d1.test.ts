import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { listWalletBalances, saveCoinRate, setMaxWalletBalance, walletService } from "./wallet.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });
// Wallet permissions belong to the default client, so each scenario names the client it runs in.
async function makeDefault(orgId: string) {
  await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
  await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, orgId));
}
async function staffIn(orgId: string, role = "owner") {
  const id = (await seedRows(h.db, [{ date: "2030-03-01" }])).order.userId!;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role } as never);
  return id;
}

describe("wallet facade", () => {
  it("shows a customer their own coins only, and staff only a visible customer's", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const b = await seedRows(h.db, [{ date: "2030-08-05" }]);
    await makeDefault(a.org.id);
    const staff = await staffIn(a.org.id);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    expect(await walletService.balance(a.order.userId!)).toBe(0);
    await expect(walletService.balance(b.order.userId!)).rejects.toThrow();
    current = null;
    await expect(walletService.balance(a.order.userId!)).rejects.toThrow();
    current = sessionFor(staff, "member", a.org.id);
    expect(await walletService.balance(a.order.userId!)).toBe(0);
    await expect(walletService.balance(b.order.userId!)).rejects.toThrow();
  });

  it("lets only staff with the give permission change coins, and keeps rate and limits to wallet managers", async () => {
    const a = await seedRows(h.db, [{ date: "2030-09-02" }]);
    await makeDefault(a.org.id);
    const staff = await staffIn(a.org.id);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    await expect(walletService.adjust({ userId: a.order.userId!, coins: 5, memo: "gift" })).rejects.toThrow();
    await expect(saveCoinRate("CAD", 0.1)).rejects.toThrow();
    await expect(setMaxWalletBalance(100)).rejects.toThrow();
    await expect(listWalletBalances({ sort: { column: "balance", dir: "desc" }, page: { page: 0, size: 5 }, range: { from: 0, to: Date.now() } } as never)).rejects.toThrow();
    current = sessionFor(staff, "member", a.org.id);
    await walletService.adjust({ userId: a.order.userId!, coins: 5, memo: "gift" });
    expect(await walletService.balance(a.order.userId!)).toBe(5);
  });
});

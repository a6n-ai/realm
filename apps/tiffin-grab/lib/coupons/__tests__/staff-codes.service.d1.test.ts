import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { listCodeIssuers, listStaffCodes } from "../staff-codes.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(seq += 1)}`;
const NOW = 1_800_000_000_000;

const mkUser = async (over: Record<string, unknown> = {}) => {
  const [u] = await h.db.insert(s.users).values({ email: `${uid("u")}@example.com`, name: "Staff", role: "admin", status: "active", isSystem: false, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date(), ...over } as never).returning();
  return u!;
};

describe("listCodeIssuers", () => {
  it("lists active non-system staff in visible orgs and fails closed when empty", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const sA = await mkUser({ name: "Rep A", role: "member" });
    const sSys = await mkUser({ name: "Sys", isSystem: true });
    const sInact = await mkUser({ name: "Off", status: "inactive" });
    const sCust = await mkUser({ name: "Cust", role: "user" });
    const sB = await mkUser({ name: "Rep B", role: "admin" });

    await h.db.insert(s.member).values([
      { organizationId: a.org.id, userId: sA.id, role: "member" },
      { organizationId: a.org.id, userId: sSys.id, role: "admin" },
      { organizationId: a.org.id, userId: sInact.id, role: "admin" },
      { organizationId: a.org.id, userId: sCust.id, role: "member" },
      { organizationId: b.org.id, userId: sB.id, role: "admin" },
    ] as never);

    expect((await listCodeIssuers(h.db, [a.org.id])).map((x) => x.publicId)).toEqual([sA.id]);
    expect(await listCodeIssuers(h.db, [])).toEqual([]);
  });
});

describe("listStaffCodes", () => {
  it("rolls up redemptions in dollars, filters status/type/issuer/search, masks customer without permission, and scopes by org", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const repA = await mkUser({ name: "Rohan", email: "rohan@example.com", role: "admin" });
    const repB = await mkUser({ name: "Other", email: "other@example.com", role: "admin" });
    await h.db.insert(s.member).values([
      { organizationId: a.org.id, userId: repA.id, role: "admin" },
      { organizationId: b.org.id, userId: repB.id, role: "admin" },
    ] as never);

    const { eq } = await import("drizzle-orm");
    await h.db.update(s.users).set({ name: "Priya Cust", email: "priya.cust@example.com" }).where(eq(s.users.id, a.user.id));

    const [cUsed] = await h.db.insert(s.coupons).values({
      code: "TG-USED1", kind: "rep_code", name: "Staff", valueAmount: "15.00", capPct: "20.00",
      maxRedemptions: 1, ownerUserId: repA.id, active: true, createdAt: NOW - 5000, expiresAt: NOW + 50_000,
    } as never).returning();
    const [cOpen] = await h.db.insert(s.coupons).values({
      code: "REP-OPEN1", kind: "rep_daily", name: "Daily", capPct: "15.00", capAmount: "30.00",
      maxRedemptions: 3, ownerUserId: repA.id, active: true, createdAt: NOW - 4000, expiresAt: NOW + 50_000,
    } as never).returning();
    await h.db.insert(s.coupons).values([
      { code: "TG-EXP1", kind: "rep_code", name: "Staff", valueAmount: "5.00", maxRedemptions: 1, ownerUserId: repA.id, active: true, createdAt: NOW - 3000, expiresAt: NOW - 100 },
      { code: "TG-REV1", kind: "rep_code", name: "Staff", valueAmount: "5.00", maxRedemptions: 1, ownerUserId: repA.id, active: false, createdAt: NOW - 2000, expiresAt: NOW + 50_000 },
      // Non-staff coupon must never show
      { code: "PUB10", kind: "fixed", name: "Pub", valueAmount: "10.00", ownerUserId: repA.id, active: true, createdAt: NOW - 1000 },
      // Hidden org b coupon
      { code: "TG-B1", kind: "rep_code", name: "Staff", valueAmount: "50.00", maxRedemptions: 1, ownerUserId: repB.id, active: true, createdAt: NOW - 1000 },
    ] as never);

    await h.db.insert(s.couponRedemptions).values([
      { couponId: cUsed!.id, userId: a.user.id, orderId: a.order.id, amountApplied: "15.00" },
      { couponId: cOpen!.id, userId: a.user.id, orderId: a.order.id, amountApplied: "7.50" },
      // Another client's redemption of the same code: counts as a use, but shows no money, customer or order.
      { couponId: cOpen!.id, userId: b.user.id, orderId: b.order.id, amountApplied: "9.00" },
    ] as never);

    const base = { now: NOW, dates: { from: String(NOW - 10_000), to: String(NOW) }, sort: { column: "created" as const, dir: "asc" as const }, size: 20, offset: 0, canCustomer: true };
    const all = await listStaffCodes(h.db, [a.org.id], base);
    expect(all.total).toBe(4);
    expect(all.agg).toEqual({ issued: 4, used: 1, open: 1, given: "22.50" });
    expect(all.rows[0]).toMatchObject({ code: "TG-USED1", amount: "15.00", uses: 1, applied: "15.00", customerName: "Priya Cust", orderPublicId: a.order.id });
    expect(all.rows[1]).toMatchObject({ code: "REP-OPEN1", uses: 2, applied: "7.50", customerName: "Priya Cust", orderPublicId: a.order.id });
    expect((await listStaffCodes(h.db, [a.org.id], { ...base, q: b.order.id })).total).toBe(0);

    // Status filter narrows table & total, while agg keeps all-status totals in range
    const expired = await listStaffCodes(h.db, [a.org.id], { ...base, status: "expired" });
    expect(expired.rows.map((r) => r.code)).toEqual(["TG-EXP1"]);
    expect(expired.agg.issued).toBe(4);
    expect((await listStaffCodes(h.db, [a.org.id], { ...base, status: "revoked" })).rows.map((r) => r.code)).toEqual(["TG-REV1"]);
    expect((await listStaffCodes(h.db, [a.org.id], { ...base, status: "unused", type: "rep_daily", issuer: repA.id })).rows.map((r) => r.code)).toEqual(["REP-OPEN1"]);

    // canCustomer: false hides customer fields and excludes customer search, while still matching order id
    const byCust = await listStaffCodes(h.db, [a.org.id], { ...base, q: "priya", canCustomer: false });
    expect(byCust.total).toBe(0);
    const byOrder = await listStaffCodes(h.db, [a.org.id], { ...base, q: a.order.id, canCustomer: false });
    expect(byOrder.total).toBe(2);
    expect(byOrder.rows[0]!.customerName).toBeNull();
    expect(byOrder.rows[0]!.customerEmail).toBeNull();

    // Empty scope fails closed
    expect(await listStaffCodes(h.db, [], base)).toEqual({ rows: [], agg: { issued: 0, used: 0, open: 0, given: "0" }, total: 0 });
  });
});

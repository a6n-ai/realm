import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { getClaimPaymentContext, rejectPayment, updatePaymentReference, uploadPaymentProof, verifyPayment } from "./payments.d1";

process.env.EMAIL_VIA_RELAY = "1";
process.env.BETTER_AUTH_URL ??= "https://example.test";
process.env.BETTER_AUTH_SECRET ??= "x".repeat(32);

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", defaultCountry: "CA" } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

async function staffIn(orgId: string) {
  const staff = (await seedOrder(h.db)).user;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff.id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: staff.id, role: "admin" } as never);
  return staff;
}

async function payingOrder() {
  const m = await seedOrder(h.db, "pending");
  const [pay] = await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: m.org.id, method: "etransfer", status: "pending_verification", amount: "50.00", surchargeAmount: "0.00" } as never).returning();
  return { ...m, pay: pay! };
}

describe("payments facade on D1", () => {
  it("verifies a payment as staff of its client: captured, order started, approval notice queued once", async () => {
    const m = await payingOrder();
    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, "member", m.org.id);
    const r = await verifyPayment(m.pay.id);
    expect(r.captured).toBe(true);
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, m.pay.id)))[0]!.status).toBe("paid");
    const again = await verifyPayment(m.pay.id);
    expect(again.captured).toBe(false);
    const notices = await h.d1.prepare("SELECT count(*) AS n FROM relay_outbox WHERE event = 'payment_approved' AND recipient_id = ?").bind(m.user.id).first<{ n: number }>();
    expect(notices!.n).toBe(1);
  });

  it("refuses verify to a customer, a signed-out caller and staff of another client", async () => {
    const m = await payingOrder();
    current = null;
    await expect(verifyPayment(m.pay.id)).rejects.toThrow();
    current = sessionFor(m.user.id, "user", m.org.id);
    await expect(verifyPayment(m.pay.id)).rejects.toThrow(/Staff only/);
    const stranger = await staffIn((await seedOrder(h.db)).org.id);
    current = sessionFor(stranger.id, "member", null);
    await expect(verifyPayment(m.pay.id)).rejects.toThrow(/not found/i);
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, m.pay.id)))[0]!.status).toBe("pending_verification");
  });

  it("shows the transfer screen to the order's customer and hides it from everyone else", async () => {
    const m = await payingOrder();
    current = sessionFor(m.user.id, "user", m.org.id);
    expect((await getClaimPaymentContext(m.pay.id))?.paymentPublicId).toBe(m.pay.id);
    const other = await seedOrder(h.db, "pending");
    current = sessionFor(other.user.id, "user", other.org.id);
    expect(await getClaimPaymentContext(m.pay.id)).toBeNull();
  });

  it("lets staff reject a payment only inside their own client, and never a customer", async () => {
    const m = await payingOrder();
    const stranger = await staffIn((await seedOrder(h.db)).org.id);
    current = sessionFor(stranger.id, "member", null);
    await expect(rejectPayment(m.pay.id, "bad proof")).rejects.toThrow();
    current = sessionFor(m.user.id, "user", m.org.id);
    await expect(rejectPayment(m.pay.id, "bad proof")).rejects.toThrow(/Staff only/);
    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, "member", m.org.id);
    await rejectPayment(m.pay.id, "bad proof");
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, m.pay.id)))[0]!.status).not.toBe("pending_verification");
  });

  it("changes a payment reference only through the order that owns the payment", async () => {
    const m = await payingOrder();
    const other = await payingOrder();
    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, "member", m.org.id);
    await expect(updatePaymentReference(other.order.id, m.pay.id, "REF-1")).rejects.toThrow(/not found/i);
    await updatePaymentReference(m.order.id, m.pay.id, "REF-1");
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, m.pay.id)))[0]!.reference).toBe("REF-1");
  });

  it("refuses a proof upload for a payment the caller cannot claim", async () => {
    const m = await payingOrder();
    const other = await seedOrder(h.db, "pending");
    current = sessionFor(other.user.id, "user", other.org.id);
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "p.png", { type: "image/png" });
    await expect(uploadPaymentProof(m.pay.id, png, png)).rejects.toThrow(/not found/i);
    expect(await h.db.select().from(s.fileSystem)).toHaveLength(0);
  });
});

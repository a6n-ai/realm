import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { parsePaymentConfig } from "@foundry/payments";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { claimPayment, rejectPayment, updatePaymentReference } from "../claim.d1";
import { cancelOpenIntent, hasChargeInFlight } from "../stripe-expiry.d1";
import { replaceMealSizeComposition } from "@/lib/catalog/meal-size-composition.d1";
import { sendMetaPurchaseOnce } from "@/lib/meta/purchase.d1";
import { emailOrderReceipt } from "@/lib/billing/email-receipt.d1";
import { forwardRelayOutbox } from "@/lib/relay/forward.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const cfg = parsePaymentConfig(undefined);
const pay = async (orderId: string, orgId: string, over: Record<string, unknown> = {}) =>
  (await h.db.insert(s.payments).values({ orderId, organizationId: orgId, status: "awaiting_payment", method: "etransfer", amount: "50.00", ...over } as never).returning())[0]!;
const getPay = async (id: string) => (await h.db.select().from(s.payments).where(eq(s.payments.id, id)))[0]!;
const acts = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId));

describe("claim / reject / reference", () => {
  it("only the owning customer or visible staff can claim, and only once", async () => {
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "pending");
    const p = await pay(a.order.id, a.org.id);
    await expect(claimPayment(h.db, { kind: "customer", userId: b.user.id }, p.id, { reference: "R1" }, cfg)).rejects.toThrow("Payment not found");
    await expect(claimPayment(h.db, { kind: "staff", userId: b.user.id, visible: [b.org.id] }, p.id, { reference: "R1" }, cfg)).rejects.toThrow("Payment not found");
    await expect(claimPayment(h.db, { kind: "staff", userId: b.user.id, visible: [] }, p.id, { reference: "R1" }, cfg)).rejects.toThrow("Payment not found");
    await expect(claimPayment(h.db, { kind: "customer", userId: a.user.id }, p.id, {}, cfg)).rejects.toThrow(/reference or upload/);
    expect((await getPay(p.id)).status).toBe("awaiting_payment");
    await claimPayment(h.db, { kind: "customer", userId: a.user.id }, p.id, { reference: "R1" }, cfg);
    expect(await getPay(p.id)).toMatchObject({ status: "pending_verification", reference: "R1" });
    expect((await acts(a.order.id)).map((x) => [x.type, x.note])).toEqual([["payment_claimed", "etransfer · ref R1"]]);
    expect(await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, a.user.id))).toHaveLength(1);
    await expect(claimPayment(h.db, { kind: "customer", userId: a.user.id }, p.id, { reference: "R2" }, cfg)).rejects.toThrow(/cannot be claimed/);
  });

  it("two racing claims leave one activity and one notice", async () => {
    const a = await seedOrder(h.db, "pending");
    const p = await pay(a.order.id, a.org.id);
    const actor = { kind: "customer", userId: a.user.id } as const;
    const res = await Promise.allSettled([claimPayment(h.db, actor, p.id, { reference: "X" }, cfg), claimPayment(h.db, actor, p.id, { reference: "Y" }, cfg)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await acts(a.order.id)).filter((x) => x.type === "payment_claimed")).toHaveLength(1);
  });

  it("reject needs staff who see the order and a pending claim; reference edits are logged", async () => {
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "pending");
    const p = await pay(a.order.id, a.org.id, { status: "pending_verification", reference: "old" });
    const mine = { kind: "staff" as const, userId: b.user.id, visible: [a.org.id] };
    const other = { kind: "staff" as const, userId: b.user.id, visible: [b.org.id] };
    await expect(rejectPayment(h.db, other, p.id, "no")).rejects.toThrow("Payment not found");
    await expect(rejectPayment(h.db, mine, p.id, "  ")).rejects.toThrow(/reason/);
    await expect(updatePaymentReference(h.db, other, p.id, "new")).rejects.toThrow("Payment not found");
    await updatePaymentReference(h.db, mine, p.id, "new");
    expect((await getPay(p.id)).reference).toBe("new");
    await rejectPayment(h.db, mine, p.id, "wrong amount");
    expect(await getPay(p.id)).toMatchObject({ status: "rejected", note: "wrong amount" });
    await expect(rejectPayment(h.db, mine, p.id, "again")).rejects.toThrow(/cannot be rejected/);
    expect((await acts(a.order.id)).map((x) => x.type).sort()).toEqual(["note", "payment_rejected"]);
  });
});

describe("meal size composition", () => {
  it("replaces items and re-stamps ongoing orders in one batch, for an all-clients actor only", async () => {
    const a = await seedOrder(h.db, "active");
    const done = await seedOrder(h.db, "cancelled");
    const item = (cat: string, i: number) => ({ name: cat, category: cat, planId: a.order.planId, label: cat, tuAmount: "1.00", sortOrder: i, role: "main" as const });
    await expect(replaceMealSizeComposition(h.db, [a.org.id], a.order.mealSizeId, [item("main", 0)])).rejects.toThrow("Meal size not found");
    await expect(replaceMealSizeComposition(h.db, "all", a.order.mealSizeId, [])).rejects.toThrow(/at least one item/);
    const rows = [item("main", 0), item("side", 1), item("side", 2)];
    expect(await replaceMealSizeComposition(h.db, "all", a.order.mealSizeId, rows)).toEqual({ ordersUpdated: 1 });
    expect((await h.db.select().from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, a.order.mealSizeId))).map((r) => r.category).sort()).toEqual(["main", "side", "side"]);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, a.order.id)))[0]).toMatchObject({ categoryCounts: { main: 1, side: 2 }, mealSlots: ["main", "side"] });
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, done.order.id)))[0]!.categoryCounts).toEqual({});
    await replaceMealSizeComposition(h.db, "all", a.order.mealSizeId, [item("main", 0)]);
    expect(await h.db.select().from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, a.order.mealSizeId))).toHaveLength(1);
  });
});

describe("meta purchase", () => {
  it("sends once for concurrent calls, never for renewals or denied consent", async () => {
    const a = await seedOrder(h.db, "active");
    const p = await pay(a.order.id, a.org.id, { status: "paid", method: "stripe", capturedAt: Date.now() });
    const sent: Record<string, unknown>[] = [];
    const deps = { send: async (x: Record<string, unknown>) => { sent.push(x); }, currency: async () => "CAD" };
    await Promise.all([sendMetaPurchaseOnce(h.db, p.id, deps), sendMetaPurchaseOnce(h.db, p.id, deps)]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ eventName: "Purchase", eventId: p.id, customData: { value: 50, currency: "CAD", order_id: a.order.id } });
    expect((await getPay(p.id)).metaPurchaseSentAt).not.toBeNull();

    const r = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ metaPurchaseEligible: false }).where(eq(s.orders.id, r.order.id));
    const rp = await pay(r.order.id, r.org.id, { status: "paid", method: "stripe" });
    const c = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ metaAttribution: { consent: false } as never }).where(eq(s.orders.id, c.order.id));
    const cp = await pay(c.order.id, c.org.id, { status: "paid", method: "stripe" });
    await sendMetaPurchaseOnce(h.db, rp.id, deps);
    await sendMetaPurchaseOnce(h.db, cp.id, deps);
    expect(sent).toHaveLength(1);
    expect((await getPay(cp.id)).metaPurchaseSentAt).toBeNull();
  });
});

describe("stripe expiry", () => {
  it("cancels only intents that can still be paid, and sees a live charge lease", async () => {
    const calls: string[] = [];
    const st = (status: string) => ({ retrieve: async () => ({ status }), cancel: async (id: string) => { calls.push(id); } });
    expect(await cancelOpenIntent(st("requires_payment_method"), "pi_1")).toBe("cancelled");
    expect(await cancelOpenIntent(st("processing"), "pi_2")).toBe("in_flight");
    expect(await cancelOpenIntent(st("canceled"), "pi_3")).toBe("none");
    expect(await cancelOpenIntent(null, "pi_4")).toBe("in_flight");
    expect(calls).toEqual(["pi_1"]);

    const a = await seedOrder(h.db, "pending");
    const p = await pay(a.order.id, a.org.id, { method: "stripe", providerRef: "pi_x" });
    expect(await hasChargeInFlight(h.db, st("requires_payment_method"), a.user.id)).toBe(false);
    expect(await hasChargeInFlight(h.db, st("processing"), a.user.id)).toBe(true);
    const { acquireLease } = await import("@/lib/runtime/lease.d1");
    await acquireLease(`stripe-charge:${p.id}`, "h", 60_000);
    expect(await hasChargeInFlight(h.db, st("requires_payment_method"), a.user.id)).toBe(true);
  });
});

describe("receipt email", () => {
  it("queues one receipt with its attachment, only for an actor who may see the order", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const deps = { signedReceiptUrl: (id: string) => `https://x/r/${id}`, now: 1_800_000_000_000 };
    await expect(emailOrderReceipt(h.db, { kind: "customer", userId: b.user.id }, a.order.id, deps)).rejects.toThrow("Order not found");
    await expect(emailOrderReceipt(h.db, { kind: "staff", userId: b.user.id, visible: [b.org.id] }, a.order.id, deps)).rejects.toThrow("Order not found");
    await emailOrderReceipt(h.db, { kind: "staff", userId: b.user.id, visible: [a.org.id] }, a.order.id, deps);
    await emailOrderReceipt(h.db, { kind: "customer", userId: a.user.id }, a.order.id, deps);
    const rows = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, a.user.id));
    expect(rows).toHaveLength(1);
    expect((rows[0]!.payload as { attachments: { url: string }[] }).attachments[0]!.url).toBe(`https://x/r/${a.order.id}`);
  });
});

describe("relay forward", () => {
  it("sends due rows, retries a failing send with backoff, skips a disabled template", async () => {
    const now = 1_900_000_000_000;
    const row = (k: string, event: string) => ({ idempotencyKey: k, event: null, recipientEmail: `${k}@example.com`, stream: "transactional", payload: { event, locale: "en", vars: {} }, status: "pending", nextAttemptAt: now - 1, updatedAt: now });
    const ok = (await h.db.insert(s.relayOutbox).values(row("fw-ok", "x") as never).returning())[0]!;
    const bad = (await h.db.insert(s.relayOutbox).values(row("fw-bad", "boom") as never).returning())[0]!;
    const off = (await h.db.insert(s.relayOutbox).values(row("fw-off", "off") as never).returning())[0]!;
    const got = (id: string) => h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.id, id)).then((r) => r[0]!);
    const deps = {
      now: () => now,
      overrides: async () => new Map(),
      render: async (r: { event: string }) => (r.event === "off" ? ("disabled" as const) : { subject: `S\n${r.event}`, html: "<p>h</p>", text: "t" }),
      send: async (m: { to: string }) => { if (m.to.startsWith("fw-bad")) throw new Error("rpc down"); return { status: "sent", messageId: `m-${m.to}` }; },
    };
    const res = await forwardRelayOutbox(h.db, deps as never, 50);
    expect(res.sent).toBeGreaterThanOrEqual(1);
    expect(await got(ok.id)).toMatchObject({ status: "sent", relayMessageId: "m-fw-ok@example.com", sentAt: now });
    expect(await got(off.id)).toMatchObject({ status: "skipped", lastError: "template disabled" });
    expect(await got(bad.id)).toMatchObject({ status: "pending", attempts: 1, lastError: "rpc down", nextAttemptAt: now + 60_000 });
    expect(res.retryAfterMs).toBe(60_000);
    expect((await forwardRelayOutbox(h.db, { ...deps, overrides: async () => null } as never, 50)).sent).toBe(0);
  });
});

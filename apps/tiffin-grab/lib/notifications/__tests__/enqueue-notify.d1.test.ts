import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { enqueueNotification, enqueueStaffNotification } from "../enqueue.d1";

vi.mock("../outbox-signal", () => ({ signalOutbox: async () => {} }));

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.notificationTemplate).values({ event: "order_activated", channel: "in_app", locale: "en", subject: "Order {{order.code}}", body: "Your order is active", enabled: true } as never);
});
afterAll(async () => { await h.close(); });
beforeEach(() => { delete process.env.EMAIL_VIA_RELAY; });

let n = 0;
const seedUser = async (over: Record<string, unknown> = {}) => {
  n += 1;
  return (await h.db.insert(s.users).values({ email: `en${n}@example.com`, phone: `+14035551${String(100 + n).padStart(3, "0")}`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date(), ...over } as never).returning())[0]!;
};

describe("enqueueNotification on D1", () => {
  it("writes engine outbox rows by default, one per channel, deduplicated", async () => {
    const u = await seedUser();
    const input = { event: "order_activated" as const, recipientId: u.id, title: "t", body: "b", data: { order: { code: "A1" } }, dedupeKey: `d1:${u.id}` };
    await enqueueNotification(h.db, input);
    await enqueueNotification(h.db, input);
    const rows = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.recipientId, u.id));
    expect(rows.map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
  });

  it("with email via relay: email to relay_outbox, in-app to the feed, and a disabled channel pref is honoured", async () => {
    process.env.EMAIL_VIA_RELAY = "1";
    const on = await seedUser();
    const off = await seedUser();
    await h.db.insert(s.notificationPrefs).values({ userId: off.id, channel: "in_app", kind: "transactional", enabled: false } as never);
    for (const u of [on, off]) {
      await enqueueNotification(h.db, { event: "order_activated", recipientId: u.id, title: "t", body: "b", data: { order: { code: "A2" } }, dedupeKey: `r:${u.id}` });
    }
    expect(await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, on.id))).toHaveLength(1);
    const feedOn = await h.db.select().from(s.notifications).where(eq(s.notifications.userId, on.id));
    expect(feedOn).toHaveLength(1);
    expect(feedOn[0]).toMatchObject({ title: "Order A2", body: "Your order is active" });
    expect(await h.db.select().from(s.notifications).where(eq(s.notifications.userId, off.id))).toHaveLength(0);
  });
});

describe("enqueueStaffNotification on D1", () => {
  it("tells only members of the client (and super admins), never another client's staff", async () => {
    const [orgA] = await h.db.insert(s.organization).values({ name: "A", slug: `a${n}`, clientCode: `CA${n}` } as never).returning();
    const [orgB] = await h.db.insert(s.organization).values({ name: "B", slug: `b${n}`, clientCode: `CB${n}` } as never).returning();
    const inA = await seedUser({ role: "admin" });
    const inB = await seedUser({ role: "admin" });
    const root = await seedUser({ role: "admin", platformRole: "super_admin" });
    await h.db.insert(s.member).values([{ userId: inA.id, organizationId: orgA!.id, role: "admin" }, { userId: inB.id, organizationId: orgB!.id, role: "admin" }] as never);
    await enqueueStaffNotification(h.db, { organizationId: orgA!.id, title: "Lead", body: "New lead", channels: ["in_app"], dedupeKey: `lead:${orgA!.id}` });
    const told = (await h.db.select({ r: s.notificationOutbox.recipientId }).from(s.notificationOutbox).where(eq(s.notificationOutbox.kind, "transactional"))).map((x) => x.r);
    expect(told).toContain(inA.id);
    expect(told).toContain(root.id);
    expect(told).not.toContain(inB.id);
  });
});

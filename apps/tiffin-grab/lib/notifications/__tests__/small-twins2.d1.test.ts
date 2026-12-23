import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { enqueueOrderNotice } from "../order-notice.d1";
import { computeNotifyNextAt, earliestPendingAt } from "../notify-next.d1";
import { dueScheduledCampaignIds } from "../campaign-schedule.d1";
import { listTemplates, upsertTemplate } from "../notification-template.service.d1";

vi.mock("../outbox-signal", () => ({ signalOutbox: async () => {} }));

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("order notice, schedule and template twins on D1", () => {
  it("queues an order notice for the order's user and nothing for a missing order", async () => {
    const { order, user } = await seedOrder(h.db, "active");
    await enqueueOrderNotice(h.db, order.id, { event: "order_activated", title: "Order {code}", body: "Order {code} is active", dedupeKey: `n:${order.id}`, channels: ["in_app"] });
    const rows = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.recipientId, user.id));
    expect(rows).toHaveLength(1);
    await enqueueOrderNotice(h.db, "ord_missing", { event: "order_activated", title: "t", body: "b", dedupeKey: "n:missing" });
    expect(await h.db.select().from(s.notificationOutbox)).toHaveLength(1);
  });

  it("next-work times follow pending outbox rows and scheduled campaigns", async () => {
    expect(await computeNotifyNextAt(h.db)).toBeNull();
    const at = Date.now() + 60_000;
    await h.db.insert(s.campaign).values({ name: "later", channels: ["email"], audience: {}, status: "scheduled", scheduledAt: at } as never);
    expect(await computeNotifyNextAt(h.db)).toBe(at);
    expect(await earliestPendingAt(h.db)).not.toBeNull();
    expect(await dueScheduledCampaignIds(h.db, at - 1)).toEqual([]);
    expect(await dueScheduledCampaignIds(h.db, at + 1)).toHaveLength(1);
  });

  it("upserts an in-app template once per event/channel/locale and rejects unknown variables", async () => {
    const base = { event: "order_activated" as const, channel: "in_app" as const, locale: "en" as const, enabled: true };
    await upsertTemplate(h.db, { ...base, subject: "Hi", body: "One" });
    await upsertTemplate(h.db, { ...base, subject: "Hi", body: "Two" });
    const rows = (await listTemplates(h.db)).filter((t) => t.event === "order_activated" && t.channel === "in_app");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.body).toBe("Two");
    await expect(upsertTemplate(h.db, { ...base, subject: "Hi", body: "{{nope.nothing}}" })).rejects.toThrow(/Unknown variables/);
  });
});

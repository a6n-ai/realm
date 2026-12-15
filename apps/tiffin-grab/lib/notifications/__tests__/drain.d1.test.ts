import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { enqueueMany } from "../engine/enqueue.d1";
import { drainPending, materializeDue } from "../drain.d1";

vi.mock("../campaign-config.d1", () => ({ campaignConfig: async () => undefined }));

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("drain and scheduled send on D1", () => {
  it("drains an in-app row into the feed and marks it sent", async () => {
    const { user } = await seedOrder(h.db, "active");
    await enqueueMany(h.db, [{ recipientId: user.id, title: "Hello", body: "World", channels: ["in_app"], dedupeKey: `drain:${user.id}` }]);
    expect(await drainPending(h.db)).toBe(1);
    const feed = await h.db.select().from(s.notifications).where(eq(s.notifications.userId, user.id));
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ title: "Hello", body: "World" });
    const [row] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.recipientId, user.id));
    expect(row!.status).toBe("sent");
    expect(await drainPending(h.db)).toBe(0);
  });

  it("returns a due campaign without a footer config to draft instead of sending", async () => {
    const [c] = await h.db.insert(s.campaign).values({ name: "due", channels: ["email"], audience: { listIds: [] }, status: "scheduled", scheduledAt: Date.now() - 1000 } as never).returning();
    await materializeDue(h.db);
    const [after] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, c!.id));
    expect(after!.status).not.toBe("sent");
    expect(await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.campaignId, c!.id))).toHaveLength(0);
  });
});

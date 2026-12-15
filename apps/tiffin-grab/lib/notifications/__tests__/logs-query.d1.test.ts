import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { loadNotificationLogs, loadSuppressedAddresses, suppressionSummary } from "../logs-query.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let campaignId: string;
beforeAll(async () => {
  h = await openD1();
  campaignId = (await h.db.insert(s.campaign).values({ name: "C", channels: ["email"], audience: {}, status: "sent" } as never).returning())[0]!.id;
});
afterAll(async () => { await h.close(); });

describe("notification logs on D1", () => {
  it("pages the outbox, pins a campaign and filters", async () => {
    const now = Date.now();
    await h.db.insert(s.notificationOutbox).values([
      { channel: "email", kind: "marketing", recipientEmail: "a@example.com", payload: {}, status: "sent", campaignId, dedupeKey: "k1", createdAt: now - 1000 },
      { channel: "email", kind: "marketing", recipientEmail: "b@example.com", payload: {}, status: "failed", campaignId, dedupeKey: "k2", createdAt: now - 500 },
      { channel: "email", kind: "transactional", recipientEmail: "c@example.com", payload: {}, status: "sent", dedupeKey: "k3", createdAt: now },
    ] as never);
    const all = await loadNotificationLogs(h.db, { range: "all" }, { now });
    expect(all.total).toBe(3);
    expect(all.rows[0]!.recipientEmail).toBe("c@example.com");
    const pinned = await loadNotificationLogs(h.db, { range: "all" }, { campaignId, now });
    expect(pinned.rows.map((r) => r.recipientEmail).sort()).toEqual(["a@example.com", "b@example.com"]);
    const linked = await loadNotificationLogs(h.db, { range: "all", campaignId }, { now });
    expect(linked.total).toBe(2);
  });

  it("lists suppressions with their campaign and summarises them", async () => {
    await h.db.insert(s.messageSuppression).values([
      { address: "x@example.com", channel: "email", scope: "marketing", reason: "unsubscribe", source: "link", campaignId },
      { address: "y@example.com", channel: "email", scope: "all", reason: "SES hard bounce", source: "ses" },
    ] as never);
    const res = await loadSuppressedAddresses(h.db, {});
    expect(res.total).toBe(2);
    const x = res.rows.find((r) => r.address === "x@example.com")!;
    expect(x.campaignName).toBe("C");
    expect(x.clearable).toBe(false);
    expect(res.rows.find((r) => r.address === "y@example.com")!.clearable).toBe(true);
    const sum = await suppressionSummary(h.db);
    expect(sum.total.unsubscribe).toBe(1);
    expect(sum.total.bounce).toBe(1);
  });
});

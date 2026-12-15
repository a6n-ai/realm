import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { campaignDetail, campaignListPageData, campaignRuns, findCampaign } from "../campaigns.page-data.d1";

vi.mock("../campaign-config.d1", () => ({ campaignConfig: async () => ({ unsubscribe: { baseUrl: "https://x.test", secret: "k" }, sender: { name: "TG", postalAddress: "1 Main St" } }) }));

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); await h.db.insert(s.app).values({} as never); });
afterAll(async () => { await h.close(); });

describe("campaign page data on D1", () => {
  it("lists marketing campaigns, finds one, and reads its detail, content and runs", async () => {
    const [c] = await h.db.insert(s.campaign).values({ name: "Promo", channels: ["email"], audience: {}, status: "draft" } as never).returning();
    await h.db.insert(s.campaignContent).values({ campaignId: c!.id, channel: "email", locale: "en", subject: "Hi", html: "<p>Hi</p>", text: "Hi" } as never);
    await h.db.insert(s.notificationOutbox).values([
      { channel: "email", kind: "marketing", recipientEmail: "a@example.com", payload: {}, status: "sent", campaignId: c!.id, dedupeKey: `cmp:${c!.id}:week:2026-12-14:u1:email` },
      { channel: "email", kind: "marketing", recipientEmail: "b@example.com", payload: {}, status: "failed", campaignId: c!.id, dedupeKey: `cmp:${c!.id}:week:2026-12-14:u2:email` },
      { channel: "email", kind: "marketing", recipientEmail: "c@example.com", payload: {}, status: "sent", campaignId: c!.id, dedupeKey: `cmp:${c!.id}:manual:1765700000000:u3:email` },
    ] as never);

    const list = await campaignListPageData(h.db, { range: "all" });
    expect(list.rows.map((r) => r.name)).toEqual(["Promo"]);

    const row = await findCampaign(h.db, c!.id);
    expect(row).not.toBeNull();
    expect(await findCampaign(h.db, "cam_missing")).toBeNull();
    const detail = await campaignDetail(h.db, row!);
    expect(detail.sendable).toBe(true);
    expect(detail.failedCount).toBe(1);
    expect(detail.content).toHaveLength(1);
    expect(detail.footer?.address).toBe("1 Main St");

    const runs = await campaignRuns(h.db, c!.id);
    const week = runs.find((r) => r.kind === "week")!;
    expect(week).toMatchObject({ key: "2026-12-14", recipients: 2, sent: 1, failed: 1 });
    expect(runs.find((r) => r.kind === "manual")).toMatchObject({ key: "1765700000000", recipients: 1 });
  });
});

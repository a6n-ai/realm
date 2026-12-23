import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { recordCampaignEvent } from "../campaign-stats.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("campaign-stats on D1", () => {
  it("stamps outbox timestamps (first-event-wins) and increments campaign counts", async () => {
    const k = tag();
    const [camp] = await h.db
      .insert(s.campaign)
      .values({ name: `Stats ${k}`, channels: ["email"], audience: {}, counts: { queued: 2 } } as never)
      .returning();

    const msg1 = `ses_${k}_1`;
    const msg2 = `ses_${k}_2`;
    const [o1, o2] = await h.db
      .insert(s.notificationOutbox)
      .values([
        { channel: "email", kind: "marketing", campaignId: camp!.id, status: "sent", providerMessageId: msg1, payload: {} },
        { channel: "email", kind: "marketing", campaignId: camp!.id, status: "sent", providerMessageId: msg2, payload: {} },
      ] as never)
      .returning();

    await recordCampaignEvent(h.db, msg1, "delivered", 1000);
    // Second delivered event on same message keeps first deliveredAt timestamp.
    await recordCampaignEvent(h.db, msg1, "delivered", 2000);
    await recordCampaignEvent(h.db, msg1, "opened", 1500);
    await recordCampaignEvent(h.db, msg2, "bounced", 1600);
    await recordCampaignEvent(h.db, msg2, "render_failed", 1700);
    // Unstamped event type still increments campaign.counts without failing.
    await recordCampaignEvent(h.db, msg1, "send", 1800);

    const [row1] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, o1!.id));
    const [row2] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, o2!.id));
    expect(row1).toMatchObject({ deliveredAt: 1000, openedAt: 1500 });
    expect(row2).toMatchObject({ bouncedAt: 1600, renderFailedAt: 1700 });

    const [updatedCamp] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, camp!.id));
    expect(updatedCamp!.counts).toEqual({
      queued: 2,
      delivered: 2,
      opened: 1,
      bounced: 1,
      render_failed: 1,
      send: 1,
    });
  });

  it("handles transactional outbox rows without campaignId and ignores unknown message ids", async () => {
    const k = tag();
    const txMsg = `ses_tx_${k}`;
    const [txRow] = await h.db
      .insert(s.notificationOutbox)
      .values({ channel: "email", kind: "transactional", status: "sent", providerMessageId: txMsg, payload: {} } as never)
      .returning();

    await recordCampaignEvent(h.db, txMsg, "clicked", 3000);
    await recordCampaignEvent(h.db, `missing_${k}`, "delivered", 3000);

    const [reloaded] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, txRow!.id));
    expect(reloaded!.clickedAt).toBe(3000);
  });
});

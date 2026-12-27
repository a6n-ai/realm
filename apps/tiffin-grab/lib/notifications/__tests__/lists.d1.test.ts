import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { listCampaigns, listSystemCampaigns } from "../lists.d1";
import { emailVolumeByStream } from "../email-volume.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); await h.db.insert(s.app).values({} as never); });
afterAll(async () => { await h.close(); });

describe("campaign lists and email volume on D1", () => {
  it("keeps system campaigns apart from the rest", async () => {
    await h.db.insert(s.campaign).values([
      { name: "Promo", channels: ["email"], audience: {}, status: "draft" },
      { name: "Menu reminder", channels: ["email"], audience: {}, status: "draft", systemKey: "menu_reminder" },
    ] as never);
    const camps = await listCampaigns(h.db, { filter: undefined, sort: { column: "name", dir: "asc" }, size: 10, offset: 0 });
    expect(camps.rows.map((r) => r.name)).toEqual(["Promo"]);
    expect((await listSystemCampaigns(h.db)).map((r) => r.name)).toEqual(["Menu reminder"]);
  });

  it("counts the last 30 days of email outbox rows per stream", async () => {
    await h.db.insert(s.notificationOutbox).values([
      { channel: "email", kind: "transactional", event: "order_activated", recipientEmail: "a@example.com", payload: {}, status: "sent", dedupeKey: "v1", deliveredAt: Date.now() },
      { channel: "email", kind: "transactional", event: "order_activated", recipientEmail: "b@example.com", payload: {}, status: "sent", dedupeKey: "v2" },
    ] as never);
    const out = await emailVolumeByStream(h.db, [{ id: "plain", kind: "untracked" } as never], Date.now());
    expect(out.plain).toMatchObject({ send: 2, delivery: 1 });
  });
});

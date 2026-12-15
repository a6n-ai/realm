import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { contactListStats, listCampaigns, listContactLists, listSystemCampaigns } from "../lists.d1";
import { contactListPageData, contactListsPageData } from "../contact-lists.page-data.d1";
import { emailVolumeByStream } from "../email-volume.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); await h.db.insert(s.app).values({} as never); });
afterAll(async () => { await h.close(); });

describe("lists, contact-list page data and email volume on D1", () => {
  it("hides group-backed lists and system campaigns, pages and sorts the rest", async () => {
    const mk = (name: string, memberCount: number) => h.db.insert(s.contactList).values({ name, consentSource: "express_optin", consentAt: Date.now(), memberCount } as never).returning().then((r) => r[0]!);
    const a = await mk("Alpha", 3);
    const b = await mk("Beta", 5);
    const g = await mk("Group list", 9);
    await h.db.insert(s.customerGroups).values({ name: "G", filters: {}, contactListPublicId: g.id } as never);
    const { rows, total } = await listContactLists(h.db, { filter: undefined, sort: { column: "name", dir: "desc" }, size: 10, offset: 0 });
    expect(rows.map((r) => r.publicId)).toEqual([b.id, a.id]);
    expect(total).toBe(2);
    expect(await contactListStats(h.db, {})).toEqual({ lists: 2, contacts: 8 });

    await h.db.insert(s.campaign).values([
      { name: "Promo", channels: ["email"], audience: {}, status: "draft" },
      { name: "Menu reminder", channels: ["email"], audience: {}, status: "draft", systemKey: "menu_reminder" },
    ] as never);
    const camps = await listCampaigns(h.db, { filter: undefined, sort: { column: "name", dir: "asc" }, size: 10, offset: 0 });
    expect(camps.rows.map((r) => r.name)).toEqual(["Promo"]);
    expect((await listSystemCampaigns(h.db)).map((r) => r.name)).toEqual(["Menu reminder"]);

    const page = await contactListsPageData(h.db, { range: "all" });
    expect(page.total).toBe(2);
    expect(page.rows.every((r) => r.isSegment === false)).toBe(true);
    expect((await contactListPageData(h.db, a.id))!.list.name).toBe("Alpha");
    expect(await contactListPageData(h.db, "cls_missing")).toBeNull();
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

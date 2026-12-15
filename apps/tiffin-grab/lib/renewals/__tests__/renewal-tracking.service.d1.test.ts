import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { getTrackRows, latestTrackActivities, listTrackActivities } from "../renewal-tracking.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("renewal-tracking.service.d1", () => {
  it("lists and summarizes track activities while skipping bare status changes and scoping by org", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [src] = await h.db.insert(s.leadSources).values({ key: `trk_${tag()}`, label: "Web" } as never).returning();
    const [staff] = await h.db.insert(s.users).values({
      email: `rep_${tag()}@example.com`,
      name: "Alice Rep",
      role: "admin",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
    } as never).returning();
    const [inqA] = await h.db.insert(s.inquiries).values({
      fullName: "Cust A",
      sourceId: src!.id,
      currentOrderId: a.order.id,
      organizationId: a.org.id,
      renewalStatus: "follow_up",
      renewalStatusSetAt: 50_000,
      renewalStatusSource: "staff",
      renewalFollowUpAt: 90_000,
    } as never).returning();
    const [inqB] = await h.db.insert(s.inquiries).values({
      fullName: "Cust B",
      sourceId: src!.id,
      currentOrderId: b.order.id,
      organizationId: b.org.id,
      renewalStatus: "not_renewed",
      renewalLostReason: "price",
      renewalStatusSetAt: 50_000,
      renewalStatusSource: "staff",
      renewalFollowUpAt: 90_000,
    } as never).returning();

    await h.db.insert(s.inquiryActivities).values([
      // Non-track types must be excluded
      { inquiryId: inqA!.id, orderId: a.order.id, organizationId: a.org.id, type: "created", createdAt: 1000 },
      { inquiryId: inqA!.id, orderId: a.order.id, organizationId: a.org.id, type: "stage_change", details: { from: "new", to: "contacted" }, createdAt: 2000 },
      // Real track activities
      { inquiryId: inqA!.id, orderId: a.order.id, organizationId: a.org.id, type: "call", note: "Left voicemail", outcome: "no_answer", createdAt: 3000, createdBy: staff!.id },
      // Reset to New (renewalStatusTo: null) WITH NO NOTE: shown in listTrackActivities, skipped in latestTrackActivities
      { inquiryId: inqA!.id, orderId: a.order.id, organizationId: a.org.id, type: "stage_change", note: "", details: { renewalStatusFrom: "follow_up", renewalStatusTo: null }, createdAt: 4000, createdBy: staff!.id },
      // Hidden-org activity linked to visible order must not leak to [a.org.id]
      { inquiryId: inqA!.id, orderId: a.order.id, organizationId: b.org.id, type: "note", note: "Secret org note", createdAt: 5000 },
      // Order B activity
      { inquiryId: inqB!.id, orderId: b.order.id, organizationId: b.org.id, type: "whatsapp", note: "Pinged B", createdAt: 6000 },
    ] as never);

    expect(await listTrackActivities(h.db, [], [a.order.id])).toEqual(new Map());
    expect(await latestTrackActivities(h.db, [], [a.order.id])).toEqual(new Map());
    expect(await getTrackRows(h.db, [], [a.order.id])).toEqual(new Map());

    const actsA = await listTrackActivities(h.db, [a.org.id], [a.order.id, b.order.id]);
    expect([...actsA.keys()]).toEqual([a.order.id]);
    expect(actsA.get(a.order.id)!.map((x) => [x.type, x.fromStatus, x.toStatus, x.actor.label])).toEqual([
      ["status_change", "follow_up", null, "Alice Rep"],
      ["call", null, null, "Alice Rep"],
    ]);

    const latestA = await latestTrackActivities(h.db, [a.org.id], [a.order.id, b.order.id]);
    expect([...latestA.keys()]).toEqual([a.order.id]);
    expect(latestA.get(a.order.id)).toEqual({ type: "call", note: "Left voicemail", at: 3000 });

    const allActs = await listTrackActivities(h.db, "all", [a.order.id, b.order.id]);
    expect(allActs.get(a.order.id)![0]!.note).toBe("Secret org note");
    expect(allActs.get(b.order.id)![0]!.actor).toEqual({ label: "System", kind: "system" });

    // getTrackRows respects visible even when passed unscoped facts, and clears followUpAt on closed tracks.
    const tracksA = await getTrackRows(h.db, [a.org.id], [a.order.id, b.order.id]);
    expect([...tracksA.keys()]).toEqual([a.order.id]);
    expect(tracksA.get(a.order.id)).toMatchObject({ status: "follow_up", source: "staff", nextFollowUpAt: 90_000, lostReason: null });

    const tracksAll = await getTrackRows(h.db, "all", [a.order.id, b.order.id]);
    expect(tracksAll.get(b.order.id)).toMatchObject({ status: "not_renewed", source: "staff", nextFollowUpAt: null, lostReason: "price" });
  });

  it("handles more than 100 orderPublicIds in latestTrackActivities without hitting D1 bind limits", async () => {
    const a = await seedOrder(h.db, "active");
    const ids = [a.order.id, ...Array.from({ length: 120 }, (_, i) => `ord_pad_${i}`)];
    const latest = await latestTrackActivities(h.db, [a.org.id], ids);
    expect(latest.size).toBe(0);
  });
});

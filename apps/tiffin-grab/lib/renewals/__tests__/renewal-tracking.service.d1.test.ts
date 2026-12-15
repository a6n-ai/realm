import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@foundry/commons";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import {
  addTrackNote,
  getTrackRows,
  latestTrackActivities,
  listTrackActivities,
  logTrackActivity,
  setTrackStatus,
} from "../renewal-tracking.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.leadSources).values([{ key: "website", label: "Website" }, { key: "manual", label: "Manual" }] as never).onConflictDoNothing();
});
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

  it("writes track statuses, notes and activities with staff attribution, org scoping, validation, and reminder dedupe", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [staff] = await h.db.insert(s.users).values({
      email: `trk_staff_${tag()}@example.com`,
      name: "Sam Tracker",
      role: "admin",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
    } as never).returning();
    const actor = { userId: staff!.id, visible: [a.org.id] };

    // Order outside visible (wrong org or empty scope) fails closed as "Order not found" and writes nothing.
    for (const visible of [[], [a.org.id]] as const) {
      const hiddenActor = { userId: staff!.id, visible: [...visible] };
      await expect(setTrackStatus(h.db, hiddenActor, b.order.id, { status: "follow_up" })).rejects.toThrow(new NotFoundError("Order not found"));
      await expect(addTrackNote(h.db, hiddenActor, b.order.id, "Secret")).rejects.toThrow(new NotFoundError("Order not found"));
      await expect(logTrackActivity(h.db, hiddenActor, b.order.id, { type: "call", outcome: "reached" })).rejects.toThrow(new NotFoundError("Order not found"));
    }
    expect(await h.db.select().from(s.inquiryActivities).where(eq(s.inquiryActivities.orderId, b.order.id))).toHaveLength(0);

    // Validation errors: not_renewed without a reason, invalid follow-up date.
    await expect(setTrackStatus(h.db, actor, a.order.id, { status: "not_renewed" })).rejects.toThrow(
      new ValidationError("A reason is required to mark a plan not renewed"),
    );
    await expect(addTrackNote(h.db, actor, a.order.id, "Bad date", Number.NaN)).rejects.toThrow(
      new ValidationError("Invalid follow-up date"),
    );

    // Status + note + call writes ensure the inquiry, stamp actor.userId, and update track rows.
    const first = await setTrackStatus(h.db, actor, a.order.id, { status: "follow_up", note: "Will decide Friday", nextFollowUpAt: 120_000 }, { now: 10_000 });
    expect(first).toEqual({ previous: null });
    await addTrackNote(h.db, actor, a.order.id, "Sent menu link", 130_000, { now: 11_000 });
    await logTrackActivity(h.db, actor, a.order.id, { type: "call", outcome: "voicemail" }, { now: 12_000 });

    const rows = await getTrackRows(h.db, [a.org.id], [a.order.id]);
    expect(rows.get(a.order.id)).toMatchObject({ status: "follow_up", source: "staff", nextFollowUpAt: 130_000, lostReason: null });

    // Repeated reminder_sent with the same reminderKey writes only one row; distinct key writes another.
    await logTrackActivity(h.db, actor, a.order.id, { type: "reminder_sent", reminderKey: "rem:same" }, { now: 13_000 });
    await logTrackActivity(h.db, actor, a.order.id, { type: "reminder_sent", reminderKey: "rem:same" }, { now: 14_000 });
    await logTrackActivity(h.db, actor, a.order.id, { type: "reminder_sent", reminderKey: "rem:other" }, { now: 15_000 });

    const acts = (await listTrackActivities(h.db, [a.org.id], [a.order.id])).get(a.order.id)!;
    expect(acts.filter((x) => x.type === "reminder_sent")).toHaveLength(2);
    expect(acts.every((x) => x.actor.kind === "staff" && x.actor.label === "Sam Tracker")).toBe(true);

    // Closing the plan clears follow-up and blocks subsequent follow-up writes.
    const closed = await setTrackStatus(h.db, actor, a.order.id, { status: "not_renewed", lostReason: "price", nextFollowUpAt: 999_000 }, { now: 16_000 });
    expect(closed).toEqual({ previous: "follow_up" });
    expect((await getTrackRows(h.db, [a.org.id], [a.order.id])).get(a.order.id)).toMatchObject({
      status: "not_renewed",
      lostReason: "price",
      nextFollowUpAt: null,
    });
    await expect(addTrackNote(h.db, actor, a.order.id, "Follow up anyway", 200_000)).rejects.toThrow(
      new ValidationError("A closed plan cannot have a follow-up"),
    );
    await expect(logTrackActivity(h.db, actor, a.order.id, { type: "callback", nextFollowUpAt: 200_000 })).rejects.toThrow(
      new ValidationError("A closed plan cannot have a follow-up"),
    );
  });
});

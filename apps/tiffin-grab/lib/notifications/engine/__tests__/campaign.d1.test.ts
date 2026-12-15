import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { contactVars, dueCampaigns, materializeCampaign } from "../campaign.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
let phoneSeq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const seedUser = async (k: string, over: Partial<typeof s.users.$inferInsert> = {}) =>
  (await h.db
    .insert(s.users)
    .values({
      email: `camp_${k}@example.com`,
      phone: `+1403${String(4000000 + (phoneSeq += 1)).slice(-7)}`,
      name: "Priya Sharma",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("campaign on D1", () => {
  it("materializes audience into marketing outbox rows, stamps sent/counts, and guards re-runs", async () => {
    const k = tag();
    const now = Date.now();
    const u1 = await seedUser(`${k}_1`, { name: "Priya Devi Sharma" });
    const [list] = await h.db
      .insert(s.contactList)
      .values({ name: `List ${k}`, consentSource: "express_optin", consentAt: now - 1_000 } as never)
      .returning();
    await h.db.insert(s.contactListMember).values({
      listId: list!.id,
      email: `ext_${k}@example.com`,
      name: "Sam",
      vars: { city: "Calgary" },
    } as never);

    const [camp] = await h.db
      .insert(s.campaign)
      .values({
        name: `Promo ${k}`,
        channels: ["email", "in_app"],
        audience: { segment: { minOrderCount: 1 }, listIds: [list!.id] },
        status: "draft",
      } as never)
      .returning();

    const res = await materializeCampaign(h.db, { resolveSegment: async () => [u1.id], now }, camp!.id);
    expect(res).toEqual({ queued: 2 });

    const [updated] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, camp!.id));
    expect(updated).toMatchObject({ status: "sent", sentAt: now, counts: { queued: 2 } });

    const outbox = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.campaignId, camp!.id));
    // u1 gets email + in_app; the external contact gets email + an in_app row with no recipient, which the in_app handler skips (same as the engine).
    expect(outbox).toHaveLength(4);
    expect(outbox.filter((r) => r.recipientId === null).map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    const u1Email = outbox.find((r) => r.recipientId === u1.id && r.channel === "email")!;
    expect(u1Email.kind).toBe("marketing");
    expect(u1Email.dedupeKey).toBe(`cmp:${camp!.id}:${u1.email}:email`);
    expect(u1Email.payload).toMatchObject({
      vars: { contact: { name: "Priya Devi Sharma", first_name: "Priya", last_name: "Devi Sharma", email: u1.email } },
    });

    // Claim guard: calling materializeCampaign on an already-sent or missing campaign is a no-op.
    expect(await materializeCampaign(h.db, { resolveSegment: async () => [u1.id], now }, camp!.id)).toEqual({ queued: 0 });
    expect(await materializeCampaign(h.db, { resolveSegment: async () => [u1.id], now }, "cam_missing")).toEqual({ queued: 0 });
    expect(await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.campaignId, camp!.id))).toHaveLength(4);
  });

  it("resumes a sending campaign idempotently without duplicating outbox rows", async () => {
    const k = tag();
    const u = await seedUser(`${k}_resume`);
    const [camp] = await h.db
      .insert(s.campaign)
      .values({
        name: `Resume ${k}`,
        channels: ["email"],
        audience: { segment: { minOrderCount: 1 } },
        status: "sending",
      } as never)
      .returning();

    // Pre-seed one outbox row as if an earlier isolate crashed mid-batch.
    await h.db.insert(s.notificationOutbox).values({
      recipientId: u.id,
      recipientEmail: u.email,
      channel: "email",
      kind: "marketing",
      campaignId: camp!.id,
      payload: {},
      dedupeKey: `cmp:${camp!.id}:${u.email}:email`,
    } as never);

    const res = await materializeCampaign(h.db, { resolveSegment: async () => [u.id] }, camp!.id);
    expect(res).toEqual({ queued: 1 });
    expect(await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.campaignId, camp!.id))).toHaveLength(1);
  });

  it("lists due scheduled campaigns only and formats contactVars", async () => {
    const k = tag();
    const now = Date.now();
    const [due, future, draft] = await h.db
      .insert(s.campaign)
      .values([
        { name: `Due ${k}`, channels: ["email"], audience: {}, status: "scheduled", scheduledAt: now - 100 },
        { name: `Future ${k}`, channels: ["email"], audience: {}, status: "scheduled", scheduledAt: now + 60_000 },
        { name: `Draft ${k}`, channels: ["email"], audience: {}, status: "draft", scheduledAt: now - 100 },
      ] as never)
      .returning();

    const dueIds = await dueCampaigns(h.db, now);
    expect(dueIds).toContain(due!.id);
    expect(dueIds).not.toContain(future!.id);
    expect(dueIds).not.toContain(draft!.id);

    expect(contactVars({ name: "  Ada Lovelace  ", email: "ada@example.com", vars: { plan: "pro" } })).toEqual({
      name: "Ada Lovelace",
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      plan: "pro",
    });
  });
});

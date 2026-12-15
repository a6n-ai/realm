import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  claimForSend,
  completeCampaign,
  createCampaign,
  createCampaignSchema,
  deleteCampaign,
  duplicateCampaign,
  getAudienceCount,
  listCampaigns,
  renameCampaign,
  retriggerCampaign,
  retryFailedCampaign,
  reviewCampaign,
  scheduleCampaign,
  scheduleDecision,
  sendCampaign,
  sendScheduledCampaign,
  setCampaignBrand,
  setCampaignBrandSchema,
  setCampaignContent,
  setCampaignContentSchema,
  updateCampaignAudience,
  updateCampaignAudienceSchema,
} from "../campaign-routes.d1";
import { ensureSystemCampaign } from "../system-campaign.d1";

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
      email: `cr_${k}@example.com`,
      phone: `+1403${String(5000000 + (phoneSeq += 1)).slice(-7)}`,
      name: `User ${k}`,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("campaign-routes on D1", () => {
  it("supports create, list, rename, brand, audience update, content revision guard, review, and send", async () => {
    const k = tag();
    const u1 = await seedUser(`${k}_1`);
    const u2 = await seedUser(`${k}_2`);
    const deps = { resolveSegment: async () => [u1.id, u2.id] };

    const parsed = createCampaignSchema(["email", "sms"]).parse({
      name: `Spring ${k}`,
      channels: ["email"],
      audience: { segment: { minOrderCount: 1 } },
      brand: "tiffin-north",
    });
    const { publicId } = await createCampaign(h.db, parsed);
    expect(publicId).toMatch(/^cam_/);

    const listed = await listCampaigns(h.db);
    expect(listed.find((c) => c.publicId === publicId)).toMatchObject({
      name: `Spring ${k}`,
      status: "draft",
      brand: "tiffin-north",
      channels: ["email"],
    });

    expect(await renameCampaign(h.db, publicId, "   ")).toEqual({ error: "Name the campaign", status: 400 });
    expect(await renameCampaign(h.db, publicId, `Spring Renamed ${k}`)).toEqual({ ok: true });
    expect(await setCampaignBrand(h.db, publicId, setCampaignBrandSchema.parse({ brand: "tiffin-west" }).brand)).toEqual({
      ok: true,
    });

    const audParsed = updateCampaignAudienceSchema.parse({ audience: { segment: { minOrderCount: 2 } } });
    expect(await updateCampaignAudience(h.db, publicId, audParsed.audience)).toEqual({ ok: true });
    expect(await updateCampaignAudience(h.db, "cam_missing", audParsed.audience)).toMatchObject({ status: 404 });
    expect(await getAudienceCount(h.db, deps, audParsed.audience)).toMatchObject({ count: 2 });

    // Missing html and unknown variables fail before writing content.
    expect(
      await setCampaignContent(h.db, publicId, { channel: "email", locale: "en", subject: "Hi" }),
    ).toMatchObject({ status: 400 });
    expect(
      await setCampaignContent(h.db, publicId, {
        channel: "email",
        locale: "en",
        subject: "Hi",
        html: "<p>{{secret.var}}</p>",
      }),
    ).toMatchObject({ status: 422 });

    // Review blocks before email content exists.
    const blockedReview = await reviewCampaign(h.db, deps, publicId, { footerConfigured: true });
    expect(blockedReview!.blocking.length).toBeGreaterThan(0);
    expect(await sendCampaign(h.db, deps, publicId, 2, { footerConfigured: true })).toMatchObject({ status: 422 });

    const contentInput = setCampaignContentSchema.parse({
      channel: "email",
      locale: "en",
      subject: "Hello {{contact.first_name}}",
      body: "Hello {{contact.first_name}}",
      html: "<p>Hello {{contact.first_name}}</p>",
      preheader: "Fresh menu",
      revision: 0,
    });
    const rev1 = await setCampaignContent(h.db, publicId, contentInput);
    expect(rev1).toMatchObject({ revision: 1 });
    if ("error" in rev1) throw new Error(rev1.error);

    const rev2 = await setCampaignContent(h.db, publicId, {
      ...contentInput,
      subject: "Updated {{contact.first_name}}",
      revision: rev1.revision,
    });
    expect(rev2).toMatchObject({ revision: 2 });

    // Stale revision guard rejects overwrite.
    expect(
      await setCampaignContent(h.db, publicId, { ...contentInput, subject: "Stale", revision: 1 }),
    ).toMatchObject({ status: 409 });

    const readyReview = await reviewCampaign(h.db, deps, publicId, { footerConfigured: true });
    expect(readyReview!.blocking).toEqual([]);
    expect(readyReview!.name).toBe(`Spring Renamed ${k}`);

    // confirmedCount mismatch triggers warning while still sending.
    const sent = await sendCampaign(h.db, deps, publicId, 1, { footerConfigured: true });
    expect(sent).toEqual({ queued: 2, warning: "Audience changed: approved 1, queued 2" });

    // Claim guard: once sent, a second send/rename/brand/audience/content edit is rejected with 409.
    expect(await sendCampaign(h.db, deps, publicId, 2, { footerConfigured: true })).toMatchObject({ status: 409 });
    expect(await claimForSend(h.db, publicId)).toBeNull();
    expect(await renameCampaign(h.db, publicId, "Too late")).toMatchObject({ status: 409 });
    expect(await setCampaignBrand(h.db, publicId, null)).toMatchObject({ status: 409 });
    expect(await updateCampaignAudience(h.db, publicId, {})).toMatchObject({ status: 409 });
    expect(await setCampaignContent(h.db, publicId, { ...contentInput, revision: 2 })).toMatchObject({ status: 409 });
  });

  it("enforces scheduling rules, scheduled send fallback to draft, and atomic claimForSend", async () => {
    const k = tag();
    const u = await seedUser(`${k}_sched`);
    const deps = { resolveSegment: async () => [u.id], now: 1_000_000 };

    expect(scheduleDecision({ status: "sent", scheduledAt: 2_000_000, now: 1_000_000 })).toMatchObject({ status: 409 });
    expect(scheduleDecision({ status: "draft", scheduledAt: 900_000, now: 1_000_000 })).toMatchObject({ status: 422 });
    expect(scheduleDecision({ status: "scheduled", scheduledAt: null, now: 1_000_000 })).toEqual({
      status: "draft",
      scheduledAt: null,
    });

    const { publicId } = await createCampaign(h.db, {
      name: `Scheduled ${k}`,
      channels: ["email"],
      audience: { segment: { minOrderCount: 1 } },
    });

    // Cannot schedule without content (422).
    expect(await scheduleCampaign(h.db, deps, publicId, 2_000_000, { footerConfigured: true })).toMatchObject({
      status: 422,
    });

    await setCampaignContent(h.db, publicId, {
      channel: "email",
      locale: "en",
      subject: "Hi",
      body: "Hi",
      html: "<p>Hi</p>",
      revision: 0,
    });
    expect(await scheduleCampaign(h.db, deps, publicId, 2_000_000, { footerConfigured: true })).toEqual({
      status: "scheduled",
      scheduledAt: 2_000_000,
    });

    // Not due yet -> queued: 0.
    expect(await sendScheduledCampaign(h.db, deps, publicId, { footerConfigured: true, now: 1_500_000 })).toEqual({
      queued: 0,
    });

    // If footerConfigured becomes false before due time, campaign reverts to draft with blocked items.
    const reverted = await sendScheduledCampaign(h.db, deps, publicId, {
      footerConfigured: false,
      now: 2_500_000,
    });
    expect(reverted.queued).toBe(0);
    expect(reverted.blocked?.length).toBeGreaterThan(0);
    const [afterRevert] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, publicId));
    expect(afterRevert).toMatchObject({ status: "draft", scheduledAt: null });

    // Reschedule and send when due + valid.
    expect(await scheduleCampaign(h.db, deps, publicId, 3_000_000, { footerConfigured: true })).toEqual({
      status: "scheduled",
      scheduledAt: 3_000_000,
    });
    expect(await sendScheduledCampaign(h.db, deps, publicId, { footerConfigured: true, now: 3_000_000 })).toEqual({
      queued: 1,
    });

    // Concurrent claimForSend test: only one caller wins draft -> sending.
    const { publicId: raceId } = await createCampaign(h.db, {
      name: `Race ${k}`,
      channels: ["email"],
      audience: {},
    });
    const claims = await Promise.all([claimForSend(h.db, raceId), claimForSend(h.db, raceId)]);
    expect(claims.filter(Boolean)).toEqual([raceId]);
  });

  it("supports duplicate, delete guard, complete, retrigger, retryFailed, and system campaign copy edits", async () => {
    const k = tag();
    const u1 = await seedUser(`${k}_dup1`);
    const u2 = await seedUser(`${k}_dup2`);
    const [list] = await h.db
      .insert(s.contactList)
      .values({ name: `List ${k}`, consentSource: "express_optin", consentAt: Date.now() - 1000 } as never)
      .returning();
    await h.db.insert(s.contactListMember).values({ listId: list!.id, email: u2.email, name: "Two" } as never);

    const deps = { resolveSegment: async () => [u1.id], now: Date.UTC(2026, 11, 20) };
    const { publicId } = await createCampaign(h.db, {
      name: `Orig ${k}`,
      channels: ["email"],
      audience: { segment: { minOrderCount: 1 } },
      brand: "brand-a",
    });
    await setCampaignContent(h.db, publicId, {
      channel: "email",
      locale: "en",
      subject: "Orig",
      body: "Body",
      html: "<p>Body</p>",
      revision: 0,
    });

    const dup = await duplicateCampaign(h.db, publicId);
    if ("error" in dup) throw new Error(dup.error);
    expect(dup.publicId).not.toBe(publicId);

    // Duplicated draft can be deleted atomically (along with its campaign_content).
    expect(await deleteCampaign(h.db, dup.publicId)).toEqual({ ok: true });
    expect(await deleteCampaign(h.db, dup.publicId)).toMatchObject({ status: 404 });
    expect(await h.db.select().from(s.campaignContent).where(eq(s.campaignContent.campaignId, dup.publicId))).toEqual([]);

    // Cannot complete a draft campaign (409).
    expect(await completeCampaign(h.db, publicId)).toMatchObject({ status: 409 });

    // Send original -> cannot delete sent campaign (409), can complete idempotently.
    expect(await sendCampaign(h.db, deps, publicId, 1, { footerConfigured: true })).toEqual({ queued: 1 });
    expect(await deleteCampaign(h.db, publicId)).toMatchObject({ status: 409 });
    expect(await completeCampaign(h.db, publicId)).toEqual({ ok: true });
    expect(await completeCampaign(h.db, publicId)).toEqual({ ok: true });

    // Retrigger scoped to listIds only mails the list member, not the original segment.
    const retriggered = await retriggerCampaign(h.db, deps, publicId, { listIds: [list!.id] });
    if ("error" in retriggered) throw new Error(retriggered.error);
    expect(retriggered.queued).toBe(1);
    const retriggeredOutbox = await h.db
      .select()
      .from(s.notificationOutbox)
      .where(eq(s.notificationOutbox.campaignId, retriggered.publicId));
    expect(retriggeredOutbox).toHaveLength(1);
    expect(retriggeredOutbox[0]!.recipientEmail).toBe(u2.email);

    // retryFailedCampaign only requeues failed rows for the target campaign.
    const [outboxRow] = await h.db
      .select()
      .from(s.notificationOutbox)
      .where(eq(s.notificationOutbox.campaignId, publicId));
    await h.db
      .update(s.notificationOutbox)
      .set({ status: "failed", nextAttemptAt: 0 })
      .where(eq(s.notificationOutbox.id, outboxRow!.id));

    expect(await retryFailedCampaign(h.db, "cam_missing")).toMatchObject({ status: 404 });
    expect(await retryFailedCampaign(h.db, publicId)).toEqual({ requeued: 1 });
    const [requeuedRow] = await h.db
      .select()
      .from(s.notificationOutbox)
      .where(eq(s.notificationOutbox.id, outboxRow!.id));
    expect(requeuedRow!.status).toBe("pending");

    // System campaign copy remains editable even though status is "sent".
    const sys = await ensureSystemCampaign(h.db, {
      key: `sys_edit_${k}`,
      name: "System",
      channels: ["email"],
      content: [{ channel: "email", locale: "en", subject: "Seed", html: "<p>Seed</p>", text: "Seed" }],
    });
    expect(
      await setCampaignContent(h.db, sys.publicId, {
        channel: "email",
        locale: "en",
        subject: "Updated Seed",
        body: "Updated",
        html: "<p>Updated</p>",
        revision: 0,
      }),
    ).toMatchObject({ revision: 1 });
  });
});

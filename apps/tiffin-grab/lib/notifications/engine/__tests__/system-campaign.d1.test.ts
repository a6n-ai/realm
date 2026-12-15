import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { suppress } from "../suppression.d1";
import { ensureSystemCampaign, runSystemCampaign } from "../system-campaign.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const seedUser = async (k: string, over: Partial<typeof s.users.$inferInsert> = {}) =>
  (await h.db
    .insert(s.users)
    .values({
      email: `sys_${k}@example.com`,
      name: `User ${k}`,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("system-campaign on D1", () => {
  it("seeds a system campaign once atomically under races and preserves staff edits", async () => {
    const k = tag();
    const key = `menu_weekly_${k}`;
    const seed = {
      key,
      name: "Weekly menu",
      channels: ["email", "in_app"] as ("email" | "in_app")[],
      content: [
        { channel: "email" as const, locale: "en", subject: "Menu is live", html: "<p>Menu</p>", text: "Menu" },
        { channel: "in_app" as const, locale: "en", subject: "Menu", body: "Check it out" },
      ],
    };

    const [a, b] = await Promise.all([ensureSystemCampaign(h.db, seed), ensureSystemCampaign(h.db, seed)]);
    expect(a.id).toBe(b.id);
    expect(a.id).toMatch(/^cam_/);

    const campaigns = await h.db.select().from(s.campaign).where(eq(s.campaign.systemKey, key));
    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]!.status).toBe("sent");

    const contents = await h.db.select().from(s.campaignContent).where(eq(s.campaignContent.campaignId, a.id));
    expect(contents).toHaveLength(2);

    // Staff edits copy: re-calling ensureSystemCampaign must never overwrite it.
    await h.db
      .update(s.campaignContent)
      .set({ subject: "Edited subject" })
      .where(eq(s.campaignContent.campaignId, a.id));
    const c = await ensureSystemCampaign(h.db, {
      ...seed,
      content: [{ channel: "email", locale: "en", subject: "Stale seed", html: "<p>x</p>", text: "x" }],
    });
    expect(c.id).toBe(a.id);
    const afterContents = await h.db.select().from(s.campaignContent).where(eq(s.campaignContent.campaignId, a.id));
    expect(afterContents.every((row) => row.subject === "Edited subject")).toBe(true);
  });

  it("runs per runKey idempotently, excludes suppressed/opted-out recipients, and 404s unknown keys", async () => {
    const k = tag();
    expect(await runSystemCampaign(h.db, `missing_${k}`, { runKey: "w1", recipients: [] })).toEqual({
      error: "System campaign not set up",
      status: 404,
    });

    const key = `menu_run_${k}`;
    const camp = await ensureSystemCampaign(h.db, {
      key,
      name: "Menu Run",
      channels: ["email"],
      content: [{ channel: "email", locale: "en", subject: "Menu", html: "<p>Hi</p>", text: "Hi" }],
    });

    const active = await seedUser(`${k}_ok`);
    const suppressed = await seedUser(`${k}_sup`);
    const optedOut = await seedUser(`${k}_off`, { notifyEmail: false });
    await suppress(h.db, { address: suppressed.email, channel: "email", reason: "unsubscribe", scope: "marketing" });

    const recipients = [
      { userId: active.id, name: "Active" },
      { userId: suppressed.id, name: "Suppressed" },
      { userId: optedOut.id, name: "OptedOut" },
    ];

    const r1 = await runSystemCampaign(h.db, key, { runKey: "2026-12-21", recipients, href: "/me/menu" });
    expect(r1).toEqual({ queued: 1 });

    // Re-running the same runKey writes 0 additional rows.
    const r1Repeat = await runSystemCampaign(h.db, key, { runKey: "2026-12-21", recipients });
    expect(r1Repeat).toEqual({ queued: 0 });

    // A new runKey sends again and accumulates counts.queued.
    const r2 = await runSystemCampaign(h.db, key, { runKey: "2026-12-28", recipients });
    expect(r2).toEqual({ queued: 1 });

    const [row] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, camp.id));
    expect(row!.counts).toMatchObject({ queued: 2 });
  });
});

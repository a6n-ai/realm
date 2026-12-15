import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { refreshCampaignResults } from "../campaign-results.d1";
import { walletCreditedEmailDraft } from "../wallet-credited-copy.d1";
import { inviteAlreadySent } from "../invite-state.d1";
import { notificationOutcomeWhere } from "../outcome.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("results, wallet copy, invite state and outcome on D1", () => {
  it("merges CloudWatch totals without lowering counts or touching webhook keys", async () => {
    const [c] = await h.db.insert(s.campaign).values({ name: "r", channels: ["email"], audience: {}, status: "sent", sentAt: Date.now() - 86_400_000, counts: { delivered: 5, bounced: 2 } } as never).returning();
    const metrics = { campaignTotals: async (id: string) => (id === c!.id ? { delivered: 3, opened: 4 } : {}) } as never;
    const out = await refreshCampaignResults(h.db, c!.id, metrics);
    expect(out!.counts).toMatchObject({ delivered: 5, opened: 4, bounced: 2 });
    const [row] = await h.db.select().from(s.campaign).where(eq(s.campaign.id, c!.id));
    expect(row!.counts).toMatchObject({ delivered: 5, opened: 4, bounced: 2 });
    expect(await refreshCampaignResults(h.db, "cam_missing", metrics)).toBeNull();
  });

  it("wallet email draft falls back to defaults, then prefers a saved email template", async () => {
    const d = await walletCreditedEmailDraft(h.db, 10, "Thanks");
    expect(d.html).toContain("{{contact.first_name|there}}");
    await h.db.insert(s.notificationTemplate).values({ event: "wallet_credited", channel: "email", locale: "en", subject: "Coins: {{coins}}", body: "x", html: "<p>Saved</p>", text: "Saved", enabled: true } as never);
    expect((await walletCreditedEmailDraft(h.db, 10, "Thanks")).html).toContain("Saved");
  });

  it("invite state and outcome fragments run on SQLite", async () => {
    await h.db.insert(s.notificationOutbox).values({ channel: "email", kind: "transactional", event: "customer_invitation", recipientEmail: "inv@example.com", payload: {}, status: "sent", dedupeKey: "inv1" } as never);
    const hit = await h.db.all(sql`select ${inviteAlreadySent("inv@example.com")} as sent`);
    expect((hit[0] as { sent: number }).sent).toBe(1);
    const miss = await h.db.all(sql`select ${inviteAlreadySent("none@example.com")} as sent`);
    expect((miss[0] as { sent: number }).sent).toBe(0);
    const delivered = await h.db.select().from(s.notificationOutbox).where(notificationOutcomeWhere("delivered"));
    expect(delivered.length).toBeGreaterThan(0);
    expect(await h.db.select().from(s.notificationOutbox).where(notificationOutcomeWhere("failed"))).toHaveLength(0);
  });
});

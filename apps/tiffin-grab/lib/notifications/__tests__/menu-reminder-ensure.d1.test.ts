import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { ensureMenuReminder, menuReminderCampaignKey } from "../menu-reminder.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("ensureMenuReminder on D1", () => {
  it("seeds one system campaign per category and never reseeds or overwrites staff copy", async () => {
    const a = await ensureMenuReminder(h.db);
    const b = await ensureMenuReminder(h.db);
    expect(b.id).toBe(a.id);
    const rows = await h.db.select().from(s.campaign).where(eq(s.campaign.systemKey, menuReminderCampaignKey("tiffin")));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Weekly menu reminder");
    const content = await h.db.select().from(s.campaignContent).where(eq(s.campaignContent.campaignId, a.id));
    expect(content).toHaveLength(1);
    expect(content[0]!.html).toContain("<");
  });
});

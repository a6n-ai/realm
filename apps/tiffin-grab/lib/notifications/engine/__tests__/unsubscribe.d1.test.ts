import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  buildOneClickUnsubscribeUrl,
  buildResubscribeUrl,
  buildUnsubscribeUrl,
  handleResubscribe,
  handleUnsubscribe,
  listUnsubscribeHeaders,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../unsubscribe.d1";
import { suppress } from "../suppression.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const SECRET = "test-unsubscribe-secret";

describe("unsubscribe on D1", () => {
  it("unsubscribes with valid token, stamps contact_list_member, and resubscribes marketing only", async () => {
    const k = tag();
    const email = `cust_${k}@example.com`;
    const otherEmail = `other_${k}@example.com`;
    const [camp] = await h.db.insert(s.campaign).values({ name: `Camp ${k}`, channels: ["email"], audience: {} } as never).returning();
    const [list] = await h.db.insert(s.contactList).values({ name: `List ${k}`, consentSource: "express_optin", consentAt: Date.now() } as never).returning();
    const [m1, m2] = await h.db
      .insert(s.contactListMember)
      .values([
        { listId: list!.id, email, name: "Cust" },
        { listId: list!.id, email: otherEmail, name: "Other" },
      ] as never)
      .returning();

    const url = new URL(buildUnsubscribeUrl("https://app.example.com", SECRET, email.toUpperCase(), camp!.id as unknown as bigint));
    const oneClick = buildOneClickUnsubscribeUrl("https://app.example.com", SECRET, email, camp!.id);
    expect(new URL(oneClick).pathname).toBe("/api/unsubscribe");
    expect(listUnsubscribeHeaders(oneClick)["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

    const token = url.searchParams.get("token")!;
    expect(verifyUnsubscribeToken(SECRET, email, token)).toBe(true);

    await handleUnsubscribe(h.db, {
      address: email,
      token,
      secret: SECRET,
      campaignId: camp!.id,
      source: "link",
    });

    const supRows = await h.db.select().from(s.messageSuppression).where(eq(s.messageSuppression.address, email));
    expect(supRows).toHaveLength(1);
    expect(supRows[0]).toMatchObject({ scope: "marketing", reason: "unsubscribe", campaignId: camp!.id, source: "link" });

    const [updatedM1] = await h.db.select().from(s.contactListMember).where(eq(s.contactListMember.id, m1!.id));
    const [untouchedM2] = await h.db.select().from(s.contactListMember).where(eq(s.contactListMember.id, m2!.id));
    expect(updatedM1!.unsubscribedAt).not.toBeNull();
    expect(untouchedM2!.unsubscribedAt).toBeNull();

    // Also add an "all"-scope bounce: handleResubscribe must remove ONLY the marketing row.
    await suppress(h.db, { address: email, channel: "email", reason: "SES hard bounce", scope: "all" });

    const resubToken = new URL(buildResubscribeUrl("https://app.example.com", SECRET, email)).searchParams.get("token")!;
    expect(await handleResubscribe(h.db, { address: email, token: resubToken, secret: SECRET })).toBe(true);

    const remaining = await h.db.select().from(s.messageSuppression).where(eq(s.messageSuppression.address, email));
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.scope).toBe("all");
    const [clearedM1] = await h.db.select().from(s.contactListMember).where(eq(s.contactListMember.id, m1!.id));
    expect(clearedM1!.unsubscribedAt).toBeNull();
  });

  it("rejects bad or missing tokens without modifying suppression or list state", async () => {
    const k = tag();
    const email = `guard_${k}@example.com`;
    await handleUnsubscribe(h.db, { address: email, token: "bad-token", secret: SECRET });
    await handleUnsubscribe(h.db, { address: null, token: signUnsubscribeToken(SECRET, email), secret: SECRET });
    expect(await h.db.select().from(s.messageSuppression).where(eq(s.messageSuppression.address, email))).toHaveLength(0);

    await suppress(h.db, { address: email, channel: "email", reason: "unsubscribe", scope: "marketing" });
    expect(await handleResubscribe(h.db, { address: email, token: signUnsubscribeToken(SECRET, email), secret: SECRET })).toBe(false);
    expect(await h.db.select().from(s.messageSuppression).where(eq(s.messageSuppression.address, email))).toHaveLength(1);
  });
});

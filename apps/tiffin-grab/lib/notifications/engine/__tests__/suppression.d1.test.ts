import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  canClearSuppression,
  clearSuppression,
  suppress,
  suppressionKind,
  suppressionRowsFor,
  suppressManually,
} from "../suppression.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("suppression on D1", () => {
  it("normalizes addresses, queries >100 addresses via json_each, and validates manual blocks", async () => {
    const k = tag();
    const email = `User.${k}@Example.COM`;
    await suppress(h.db, { address: `  ${email}  `, channel: "email", reason: "SES hard bounce" });

    const many = Array.from({ length: 120 }, (_, i) => `other${i}_${k}@example.com`);
    many.push(email);
    const found = await suppressionRowsFor(h.db, many);
    expect(found).toEqual([{ address: email.toLowerCase(), channel: "email", scope: "all" }]);
    expect(await suppressionRowsFor(h.db, [])).toEqual([]);

    expect(await suppressManually(h.db, { address: "not-an-email", channel: "email" })).toMatchObject({ status: 422 });
    expect(await suppressManually(h.db, { address: "123", channel: "sms" })).toMatchObject({ status: 422 });

    const manualEmail = `manual_${k}@example.com`;
    expect(await suppressManually(h.db, { address: manualEmail, channel: "email" })).toEqual({ ok: true });
    expect(await suppressManually(h.db, { address: "+1 (403) 555-0199", channel: "sms" })).toEqual({ ok: true });

    const [row] = await h.db
      .select()
      .from(s.messageSuppression)
      .where(eq(s.messageSuppression.address, manualEmail));
    expect(row).toMatchObject({ scope: "marketing", reason: "manual", source: "admin" });
    expect(canClearSuppression("manual")).toBe(true);
    expect(await clearSuppression(h.db, row!.id)).toEqual({ ok: true });
    expect(await clearSuppression(h.db, row!.id)).toMatchObject({ status: 404 });
  });

  it("never lets a bounce or manual block overwrite an opt-out, and keeps first opt-out attribution", async () => {
    const k = tag();
    const email = `optout_${k}@example.com`;
    const [camp1] = await h.db.insert(s.campaign).values({ name: `C1 ${k}`, channels: ["email"], audience: {} } as never).returning();
    const [camp2] = await h.db.insert(s.campaign).values({ name: `C2 ${k}`, channels: ["email"], audience: {} } as never).returning();

    await suppress(h.db, {
      address: email,
      channel: "email",
      reason: "unsubscribe",
      scope: "marketing",
      campaignId: camp1!.id,
      source: "link",
    });

    // Repeat opt-out keeps first campaignId/source.
    await suppress(h.db, {
      address: email,
      channel: "email",
      reason: "unsubscribe",
      scope: "marketing",
      campaignId: camp2!.id,
      source: "one-click",
    });

    // Bounce or manual block on the same (address, channel, scope) cannot overwrite the recipient's opt-out.
    await suppress(h.db, {
      address: email,
      channel: "email",
      reason: "SES hard bounce",
      scope: "marketing",
    });
    expect(await suppressManually(h.db, { address: email, channel: "email" })).toEqual({ ok: true });

    const [row] = await h.db
      .select()
      .from(s.messageSuppression)
      .where(and(eq(s.messageSuppression.address, email), eq(s.messageSuppression.scope, "marketing")));
    expect(row).toMatchObject({ reason: "unsubscribe", campaignId: camp1!.id, source: "link" });
    expect(suppressionKind(row!.reason)).toBe("unsubscribe");
    expect(canClearSuppression(row!.reason)).toBe(false);

    // clearSuppression refuses to clear an opt-out (409) and leaves the row intact.
    expect(await clearSuppression(h.db, row!.id)).toMatchObject({ status: 409 });
    expect(await suppressionRowsFor(h.db, [email])).toHaveLength(1);
  });

  it("scopes bounce (all) separately from unsubscribe (marketing) and clears bounces only", async () => {
    const k = tag();
    const email = `both_${k}@example.com`;
    await suppress(h.db, { address: email, channel: "email", reason: "SES hard bounce", scope: "all" });
    await suppress(h.db, { address: email, channel: "email", reason: "unsubscribe", scope: "marketing" });

    const rows = await h.db.select().from(s.messageSuppression).where(eq(s.messageSuppression.address, email));
    expect(rows).toHaveLength(2);
    const bounceRow = rows.find((r) => r.scope === "all")!;
    const unsubRow = rows.find((r) => r.scope === "marketing")!;

    expect(await clearSuppression(h.db, bounceRow.id)).toEqual({ ok: true });
    expect(await clearSuppression(h.db, unsubRow.id)).toMatchObject({ status: 409 });
    expect(await suppressionRowsFor(h.db, [email])).toEqual([{ address: email, channel: "email", scope: "marketing" }]);
  });
});

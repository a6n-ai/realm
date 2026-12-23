import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IMPLIED_CONSENT_MS } from "@relay/engine";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  classifyAudience,
  countAudience,
  dedupeRecipients,
  isConsentValid,
  resolveAudience,
  resolveAudienceDetailed,
} from "../audience.d1";
import { suppress } from "../suppression.d1";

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
      email: `aud_${k}@example.com`,
      phone: `+1403${String(3000000 + (phoneSeq += 1)).slice(-7)}`,
      name: `User ${k}`,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("audience on D1", () => {
  it("resolves segment + live lists, dedupes keeping userId and list vars, and classifies suppressions", async () => {
    const k = tag();
    const now = Date.now();
    const segUser = await seedUser(`${k}_seg`, { email: `Shared.${k}@Example.com`, name: "Asha Rao" });
    const bounceUser = await seedUser(`${k}_bnc`);
    await suppress(h.db, { address: bounceUser.email, channel: "email", reason: "SES hard bounce", scope: "all" });

    const [liveList] = await h.db
      .insert(s.contactList)
      .values({ name: `Live ${k}`, consentSource: "express_optin", consentAt: now - 1_000 } as never)
      .returning();

    const unsubEmail = `unsub_${k}@example.com`;
    const listUnsubEmail = `list_unsub_${k}@example.com`;
    await suppress(h.db, { address: unsubEmail, channel: "email", reason: "unsubscribe", scope: "marketing" });

    await h.db.insert(s.contactListMember).values([
      // Overlaps segment user by normalized email: userId must win while list vars survive.
      { listId: liveList!.id, email: `shared.${k}@example.com`, name: "List Name", vars: { tier: "gold" } },
      { listId: liveList!.id, email: `pure_${k}@example.com`, name: "Pure Member", vars: { code: "WELCOME" } },
      { listId: liveList!.id, email: unsubEmail, name: "Suppressed Unsub" },
      { listId: liveList!.id, email: listUnsubEmail, name: "List Unsub", unsubscribedAt: now - 500 },
      { listId: liveList!.id, email: "not-an-email", name: "Invalid" },
    ] as never);

    const resolveSegment = vi.fn(async () => [segUser.id, bounceUser.id]);
    const detailed = await resolveAudienceDetailed(
      h.db,
      { resolveSegment, now },
      { segment: { minOrderCount: 1 }, listIds: [liveList!.id] },
    );

    expect(resolveSegment).toHaveBeenCalledWith({ minOrderCount: 1 });
    expect(detailed.breakdown).toEqual({
      eligible: 2,
      excluded: { unsubscribed: 2, suppressed: 1, noConsent: 0, invalid: 1, duplicates: 1 },
    });
    expect(detailed.recipients).toEqual([
      expect.objectContaining({ userId: segUser.id, email: `shared.${k}@example.com`, name: "Asha Rao", vars: { tier: "gold" } }),
      expect.objectContaining({ email: `pure_${k}@example.com`, name: "Pure Member", vars: { code: "WELCOME" } }),
    ]);

    expect(await resolveAudience(h.db, { resolveSegment, now }, { segment: { minOrderCount: 1 }, listIds: [liveList!.id] })).toHaveLength(2);
    expect(await countAudience(h.db, { resolveSegment, now }, { segment: { minOrderCount: 1 }, listIds: [liveList!.id] })).toBe(2);
  });

  it("enforces CASL consent expiry vs US opt-out rules and fails closed on empty/non-order segments", async () => {
    const k = tag();
    const now = Date.now();
    const [expiredPurchaseList] = await h.db
      .insert(s.contactList)
      .values({ name: `Old ${k}`, consentSource: "purchase", consentAt: now - IMPLIED_CONSENT_MS - 1_000 } as never)
      .returning();

    await h.db.insert(s.contactListMember).values([
      { listId: expiredPurchaseList!.id, email: `old1_${k}@example.com`, name: "Old 1" },
      { listId: expiredPurchaseList!.id, email: `old2_${k}@example.com`, name: "Old 2" },
    ] as never);

    expect(isConsentValid("purchase", now - IMPLIED_CONSENT_MS - 1_000, now, "CA")).toBe(false);
    expect(isConsentValid("purchase", now - IMPLIED_CONSENT_MS - 1_000, now, "US")).toBe(true);

    // CA defaults to CASL: lapsed purchase list contributes 0 recipients and counts noConsent.
    const ca = await resolveAudienceDetailed(
      h.db,
      { resolveSegment: async () => [], now, mailingCountry: "CA" },
      { listIds: [expiredPurchaseList!.id] },
    );
    expect(ca.recipients).toEqual([]);
    expect(ca.breakdown.excluded.noConsent).toBe(2);

    // US has no implied-consent expiry.
    const us = await resolveAudienceDetailed(
      h.db,
      { resolveSegment: async () => [], now, mailingCountry: "US" },
      { listIds: [expiredPurchaseList!.id] },
    );
    expect(us.recipients).toHaveLength(2);

    // Segment without an order rule fails closed without invoking resolveSegment.
    const resolveSegment = vi.fn(async () => ["usr_should_not_run"]);
    const noOrder = await resolveAudienceDetailed(
      h.db,
      { resolveSegment, now },
      { segment: { requireVerifiedPhone: true }, listIds: ["ctl_missing"] },
    );
    expect(resolveSegment).not.toHaveBeenCalled();
    expect(noOrder.recipients).toEqual([]);
    expect(noOrder.breakdown.eligible).toBe(0);
  });

  it("handles >100 segment ids and >100 addresses without hitting D1's 100-param limit", async () => {
    const k = tag();
    const users: Awaited<ReturnType<typeof seedUser>>[] = [];
    for (let i = 0; i < 110; i++) {
      users.push(await seedUser(`${k}_bulk_${i}`));
    }
    await suppress(h.db, { address: users[0]!.email, channel: "email", reason: "bounce", scope: "all" });

    const detailed = await resolveAudienceDetailed(
      h.db,
      { resolveSegment: async () => users.map((u) => u.id) },
      { segment: { minTotalSpend: 10 } },
    );
    expect(detailed.breakdown.eligible).toBe(109);
    expect(detailed.breakdown.excluded.suppressed).toBe(1);

    // Pure helpers sanity check.
    expect(dedupeRecipients([{ email: "A@B.COM", vars: { a: "1" } }, { userId: "u1", email: "a@b.com", vars: { b: "2" } }])).toEqual([
      { userId: "u1", email: "a@b.com", vars: { a: "1", b: "2" } },
    ]);
    expect(
      classifyAudience({
        candidates: [{ email: "ok@example.com" }],
        lapsedListMembers: 1,
        unsubscribedListMembers: 2,
        suppressions: [],
      }).breakdown,
    ).toEqual({
      eligible: 1,
      excluded: { unsubscribed: 2, suppressed: 0, noConsent: 1, invalid: 0, duplicates: 0 },
    });
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { loadFaqGroupsD1 } from "./faq-data.d1";
import { listAllFaqsD1, listPublicFaqsD1, retireFaqD1, saveFaqD1 } from "./faqs.service.d1";
import { loadHealthDishesD1 } from "./health-dishes.d1";
import { loadKitchenCountsD1 } from "./kitchen-counts.d1";
import { publicPagesCache } from "./public-cache.shared";
import { loadSiteFactsD1 } from "./site-facts.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("public site data on D1", () => {
  it("shows an org's own FAQs instead of the brand's, and drops a retired one", async () => {
    const { org } = await seedRows(h.db, [{ date: "2030-10-01" }]);
    await saveFaqD1(h.db, "all", null, { question: "Brand Q", answer: "Brand A" }, null);
    expect((await listPublicFaqsD1(h.db, org.id, "tiffingrab")).map((f) => f.question)).toEqual(["Brand Q"]);

    const own = await saveFaqD1(h.db, "all", null, { question: "Own Q", answer: "Own A", organizationId: org.id }, null);
    await publicPagesCache.evictAll();
    expect((await listPublicFaqsD1(h.db, org.id, "tiffingrab")).map((f) => f.question)).toEqual(["Own Q"]);
    expect((await listPublicFaqsD1(h.db, null, "tiffingrab")).map((f) => f.question)).toEqual(["Brand Q"]);
    expect((await listPublicFaqsD1(h.db, null, "healthgrab"))).toEqual([]);

    await retireFaqD1(h.db, "all", own.publicId, null);
    expect((await listPublicFaqsD1(h.db, org.id, "tiffingrab")).map((f) => f.question)).toEqual(["Brand Q"]);
    expect((await listAllFaqsD1(h.db, [org.id], "tiffingrab")).map((f) => f.question).sort()).toEqual(["Brand Q", "Own Q"]);
    await expect(saveFaqD1(h.db, "all", "faq_missing", { answer: "x" }, null)).rejects.toThrow(/not found/i);
  });

  it("builds the FAQ from live facts when none are saved, and reads the other loaders without a catalog", async () => {
    expect((await loadFaqGroupsD1(h.db, null, "healthgrab"))).toEqual([]);
    const groups = await loadFaqGroupsD1(h.db, null, "tiffingrab");
    expect(groups.length).toBeGreaterThan(0);
    const facts = await loadSiteFactsD1(h.db);
    expect(facts.currency).toBeTruthy();
    expect(await loadHealthDishesD1(h.db, null)).toEqual([]);
    const counts = await loadKitchenCountsD1(h.db, Date.parse("2031-01-01"));
    expect(counts?.households).toBeGreaterThanOrEqual(0);
  });
});

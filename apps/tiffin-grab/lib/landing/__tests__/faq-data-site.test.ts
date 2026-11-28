import { describe, expect, it, vi } from "vitest";

const listPublicFaqs = vi.fn(async (_org: string | null, _site: string): Promise<{ question: string; answer: string }[]> => []);
vi.mock("@/lib/landing/faqs.service", () => ({ listPublicFaqs: (o: string | null, s: string) => listPublicFaqs(o, s) }));
vi.mock("@/lib/landing/site-facts", () => ({ loadSiteFacts: async () => ({}) }));
vi.mock("@/lib/referrals/offer", () => ({ loadReferralOffer: async () => ({ on: false }) }));
vi.mock("@/lib/landing/faq-list", () => ({ buildFaq: () => [{ heading: "Generated", items: [] }] }));

const { loadFaqGroups, healthFaqsExist } = await import("../faq-data");

describe("loadFaqGroups", () => {
  it("shows no FAQ for an empty healthgrab list, with no Indian fallback", async () => {
    expect(await loadFaqGroups(null, "healthgrab")).toEqual([]);
    expect(listPublicFaqs).toHaveBeenCalledWith(null, "healthgrab");
  });

  it("falls back to the generated list on the main site", async () => {
    expect(await loadFaqGroups(null, "tiffingrab")).toEqual([{ heading: "Generated", items: [] }]);
  });

  it("healthFaqsExist is false for no questions, true once one is saved", async () => {
    listPublicFaqs.mockResolvedValueOnce([]);
    expect(await healthFaqsExist()).toBe(false);
    listPublicFaqs.mockResolvedValueOnce([{ question: "q", answer: "a" }]);
    expect(await healthFaqsExist()).toBe(true);
  });
});

import { describe, expect, it, vi } from "vitest";

let groups: { heading: string; items: { q: string; a: string }[] }[] = [];
vi.mock("@/lib/landing/faq-data", () => ({ loadFaqGroups: async () => groups }));
vi.mock("@/lib/tenant/site-org", () => ({ siteOrgId: async () => null }));
vi.mock("@/lib/landing/meta", () => ({ pageMeta: () => ({}) }));
vi.mock("@/components/landing/faq-view", () => ({ FaqView: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

const { default: Page } = await import("../page");
const params = Promise.resolve({ org: "brand" });

describe("health /faq", () => {
  it("is a 404 with no questions", async () => {
    groups = [];
    await expect(Page({ params })).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("renders when there are questions", async () => {
    groups = [{ heading: "", items: [{ q: "q", a: "a" }] }];
    await expect(Page({ params })).resolves.toBeTruthy();
  });
});

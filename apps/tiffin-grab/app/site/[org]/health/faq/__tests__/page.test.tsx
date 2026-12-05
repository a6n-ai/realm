import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

type Group = { heading: string; items: { q: string; a: string }[] };
let groups: Group[] = [];
vi.mock("@/lib/landing/faq-data", () => ({ loadFaqGroups: async () => groups }));
vi.mock("@/lib/tenant/site-org", () => ({ siteOrgId: async () => null }));
vi.mock("@/lib/landing/meta", () => ({ pageMeta: () => ({}) }));
vi.mock("@/components/landing/health/faq-view", () => ({ HealthFaqView: () => null }));

const { default: Page } = await import("../page");
const params = Promise.resolve({ org: "brand" });

/** The groups the page hands to its FAQ view. */
async function shown(): Promise<Group[]> {
  const page = (await Page({ params })) as ReactElement<{ groups: Group[] }>;
  return page.props.groups;
}

describe("health /faq", () => {
  it("404s until questions are saved", async () => {
    groups = [];
    await expect(shown()).rejects.toThrow();
  });
  it("shows the saved questions when there are some", async () => {
    groups = [{ heading: "", items: [{ q: "q", a: "a" }] }];
    expect(await shown()).toBe(groups);
  });
});

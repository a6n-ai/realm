import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { HEALTH_FAQS } from "@/components/landing/health/faqs";

type Group = { heading: string; items: { q: string; a: string }[] };
let groups: Group[] = [];
vi.mock("@/lib/landing/faq-data", () => ({ loadFaqGroups: async () => groups }));
vi.mock("@/lib/tenant/site-org", () => ({ siteOrgId: async () => null }));
vi.mock("@/lib/landing/meta", () => ({ pageMeta: () => ({}) }));
vi.mock("@/components/landing/faq-view", () => ({ FaqView: () => null }));
vi.mock("@/components/landing/health/sections", () => ({ PageHero: () => null, Closing: () => null }));

const { default: Page } = await import("../page");
const params = Promise.resolve({ org: "brand" });

/** The groups the page hands to its FAQ list. */
async function shown(): Promise<Group[]> {
  const page = (await Page({ params })) as ReactElement<{ children: ReactElement<{ groups?: Group[] }>[] }>;
  const list = page.props.children.find((c) => c.props.groups);
  if (!list?.props.groups) throw new Error("no FAQ list on the page");
  return list.props.groups;
}

describe("health /faq", () => {
  it("shows Health's own list until questions are saved", async () => {
    groups = [];
    expect(await shown()).toEqual([{ heading: "", items: HEALTH_FAQS }]);
  });
  it("shows the saved questions when there are some", async () => {
    groups = [{ heading: "", items: [{ q: "q", a: "a" }] }];
    expect(await shown()).toBe(groups);
  });
});

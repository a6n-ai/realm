import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/components/landing/breadcrumb-schema", () => ({ BreadcrumbSchema: () => null }));
vi.mock("@/components/landing/faq-accordion", () => ({ FaqAccordion: () => null }));
vi.mock("@/components/landing/public-shell", () => ({ PageIntro: () => null }));

const { FaqView } = await import("../faq-view");

describe("FaqView", () => {
  it("emits no FAQPage JSON-LD without questions", () => {
    expect(renderToStaticMarkup(<FaqView groups={[]} />)).not.toContain("FAQPage");
    expect(renderToStaticMarkup(<FaqView groups={[{ heading: "", items: [{ q: "q", a: "a" }] }]} />)).toContain("FAQPage");
  });
});

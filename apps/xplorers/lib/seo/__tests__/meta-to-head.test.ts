import { describe, expect, it } from "vitest";
import { buildMetadata } from "@/lib/seo";
import { metadataToHead } from "../meta-to-head";

describe("metadataToHead", () => {
  it("converts what buildMetadata returns", () => {
    const { meta, links } = metadataToHead(buildMetadata({ title: "T", description: "D", path: "/x" }));
    expect(meta).toContainEqual({ title: "T" });
    expect(meta).toContainEqual({ name: "description", content: "D" });
    expect(meta).toContainEqual({ property: "og:title", content: "T" });
    expect(meta).toContainEqual({ property: "og:description", content: "D" });
    expect(meta).toContainEqual({ property: "og:site_name", content: expect.any(String) });
    expect(meta).toContainEqual({ property: "og:locale", content: "en_SG" });
    expect(meta).toContainEqual({ property: "og:type", content: "website" });
    expect(meta).toContainEqual({ property: "og:url", content: expect.stringMatching(/\/x$/) });
    expect(meta).toContainEqual({ name: "twitter:card", content: "summary" });
    expect(meta).toContainEqual({ name: "twitter:title", content: "T" });
    expect(meta).toContainEqual({ name: "robots", content: "index, follow" });
    expect(links).toEqual([{ rel: "canonical", href: expect.stringMatching(/\/x$/) }]);
  });

  it("writes noindex robots", () => {
    const { meta } = metadataToHead(buildMetadata({ title: "T", description: "D", path: "/x", noIndex: true }));
    expect(meta).toContainEqual({ name: "robots", content: "noindex, nofollow" });
  });

  it("accepts a title object and a string robots, and skips absent fields", () => {
    const { meta, links } = metadataToHead({ title: { absolute: "A" }, robots: "noindex" });
    expect(meta).toEqual([{ title: "A" }, { name: "robots", content: "noindex" }]);
    expect(links).toEqual([]);
  });

  it("emits images for openGraph and twitter", () => {
    const { meta } = metadataToHead({ openGraph: { images: ["/a.png"] }, twitter: { images: [{ url: "/b.png" }] } });
    expect(meta).toContainEqual({ property: "og:image", content: "/a.png" });
    expect(meta).toContainEqual({ name: "twitter:image", content: "/b.png" });
  });
});

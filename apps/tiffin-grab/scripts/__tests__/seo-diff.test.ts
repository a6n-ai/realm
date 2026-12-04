import { describe, expect, it } from "vitest";
import { diffSeo, extractSeo } from "../seo-diff";

const page = (over: { title?: string; canonical?: string; jsonLd?: string; nonce?: string; script?: string; robots?: string } = {}) => `<!doctype html><html><head>
<title>${over.title ?? "TiffinGrab | Home food"}</title>
<meta name="description" content="Fresh meals">
<meta name="robots" content="${over.robots ?? "index,follow"}">
<link rel="canonical" href="${over.canonical ?? "https://tiffingrab.ca/menu"}">
<meta property="og:title" content="Menu"><meta property="og:image" content="https://tiffingrab.ca/og.png">
${over.jsonLd === "" ? "" : `<script type="application/ld+json">${over.jsonLd ?? '{"@type":"Restaurant","name":"TiffinGrab"}'}</script>`}
<script nonce="${over.nonce ?? "abc"}" src="${over.script ?? "/_next/static/chunks/abc123.js"}"></script>
</head><body><h1>Menu</h1><h1>Week</h1></body></html>`;
const seo = (html: string, status = 200) => extractSeo(html, new Headers({ "content-type": "text/html", "cache-control": "public, max-age=60" }), status);

describe("extractSeo", () => {
  it("decodes an entity once, so escaped markup stays text", () => {
    expect(seo("<title>&amp;lt;b&amp;gt; &amp; co</title>").title).toBe("&lt;b&gt; & co");
  });
  it("reads the tags that search engines and link previews use", () => {
    expect(seo(page())).toMatchObject({
      status: 200,
      title: "TiffinGrab | Home food",
      description: "Fresh meals",
      canonical: "https://tiffingrab.ca/menu",
      robots: "index,follow",
      ogTitle: "Menu",
      ogImage: "https://tiffingrab.ca/og.png",
      h1: ["Menu", "Week"],
    });
  });
  it("keeps JSON-LD as canonical JSON, so key order and spacing do not count", () => {
    const a = seo(page({ jsonLd: '{"name":"TiffinGrab","@type":"Restaurant"}' })).jsonLd;
    const b = seo(page({ jsonLd: '{ "@type": "Restaurant", "name": "TiffinGrab" }' })).jsonLd;
    expect(a).toEqual(b);
  });
});

describe("diffSeo", () => {
  it("finds nothing between identical pages", () => {
    expect(diffSeo(seo(page()), seo(page()))).toEqual([]);
  });
  it.each([
    ["a changed canonical", { canonical: "https://tiffingrab.ca/other" }, "canonical"],
    ["a title change", { title: "Other" }, "title"],
    ["a robots change", { robots: "noindex" }, "robots"],
    ["a missing JSON-LD block", { jsonLd: "" }, "jsonLd"],
  ])("reports %s as one difference", (_name, over, key) => {
    const diffs = diffSeo(seo(page()), seo(page(over)));
    expect(diffs.map((d) => d.path)).toEqual([key]);
  });
  it("reports a status change", () => {
    expect(diffSeo(seo(page(), 200), seo(page(), 404)).map((d) => d.path)).toEqual(["status"]);
  });
  it("ignores nonces and build-hashed asset names, which differ on every build", () => {
    expect(diffSeo(seo(page({ nonce: "a1" })), seo(page({ nonce: "b2", script: "/_tg/assets/x-9f8e7d.js" })))).toEqual([]);
  });
  it("compares the cache-control header, which decides what the edge keeps", () => {
    const a = extractSeo(page(), new Headers({ "cache-control": "public, max-age=60" }), 200);
    const b = extractSeo(page(), new Headers({ "cache-control": "no-store" }), 200);
    expect(diffSeo(a, b).map((d) => d.path)).toEqual(["headers.cache-control"]);
  });
});

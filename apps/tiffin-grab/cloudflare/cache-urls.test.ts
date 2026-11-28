import { describe, expect, it } from "vitest";
import { purgeUrls } from "../../../scripts/cloudflare-cache-urls.mjs";
import healthPages from "../lib/routing/health-pages.json";
import pages from "../lib/routing/public-pages.json";

describe("deploy purge URLs", () => {
  it("covers the apex pages and every health. page", () => {
    const urls: string[] = purgeUrls("tiffingrab.ca", pages, healthPages);
    expect(urls).toContain("https://tiffingrab.ca/menu");
    for (const p of healthPages) expect(urls).toContain(`https://health.tiffingrab.ca${p}`);
    expect(urls).toHaveLength(pages.length + healthPages.length);
  });
});

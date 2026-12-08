import { SELF } from "cloudflare:test";
import { expect, test } from "vitest";

const get = async (url: string) => (await SELF.fetch(url)).text();

test("public pages render with a canonical link and set no cookie", async () => {
  for (const path of ["/", "/about", "/privacy", "/terms"]) {
    const res = await SELF.fetch(`http://localhost${path}`);
    const html = await res.text();
    expect(res.status, path).toBe(200);
    expect(html, path).toContain('rel="canonical"');
    expect(html, path).toContain(`href="http://localhost${path}"`);
    expect(res.headers.getSetCookie(), path).toEqual([]);
    expect(html, path).toContain('href="http://app.localhost/login"');
    expect(html, path).toContain('href="http://app.localhost/signup"');
  }
});

test("privacy and terms say the legal text is pending", async () => {
  for (const path of ["/privacy", "/terms"]) {
    expect(await get(`http://localhost${path}`), path).toContain("Final legal text is pending");
  }
});

test("robots.txt opens the public host and closes the app host", async () => {
  const open = await get("http://localhost/robots.txt");
  expect(open).toContain("Sitemap: http://localhost/sitemap.xml");
  expect(open).not.toContain("Disallow: /");
  expect(await get("http://app.localhost/robots.txt")).toContain("Disallow: /");
});

test("the sitemap lists the public pages, on the public host only", async () => {
  const xml = await get("http://localhost/sitemap.xml");
  for (const path of ["/", "/about", "/privacy", "/terms"]) expect(xml).toContain(`<loc>http://localhost${path}</loc>`);
  expect((await SELF.fetch("http://app.localhost/sitemap.xml")).status).toBe(404);
});

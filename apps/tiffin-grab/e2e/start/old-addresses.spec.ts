import { expect, test } from "@playwright/test";
import { START_URL } from "../helpers/start-url";

const MOVED = ["/plans?utm=a", "/menu/weekly", "/me/profile", "/me/profile?section=x&y=1", "/trial", "/dashboard/holidays/abc123", "/dashboard/wallet", "/terms-and-conditions"];

for (const path of MOVED) {
  test(`${path} moves to its new address`, async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ baseURL: START_URL, storageState: { cookies: [], origins: [] } });
    expect([307, 308]).toContain((await ctx.get(path, { maxRedirects: 0 })).status());
    await ctx.dispose();
  });
}

test("the public pages carry the link header", async ({ request }) => {
  for (const path of ["/", "/pricing", "/faq", "/locations"]) {
    expect((await request.get(`${START_URL}${path}`)).headers().link, path).toContain(`rel="alternate"`);
  }
});

test("a hashed build file is kept for a year", async ({ request }) => {
  const html = await (await request.get(`${START_URL}/pricing`)).text();
  const asset = html.match(/\/assets\/[^"'\s]+\.js/)?.[0];
  expect(asset).toBeTruthy();
  const res = await request.get(`${START_URL}${asset}`);
  expect([res.status(), res.headers()["cache-control"]]).toEqual([200, "public, max-age=31536000, immutable"]);
});

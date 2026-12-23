import { expect, test } from "@playwright/test";
import { START_URL } from "../helpers/start-url";
import { expectServedByStart } from "../helpers/served-by";

test.use({ baseURL: START_URL, storageState: { cookies: [], origins: [] } });

test("a photo on the home page is served smaller than the original, and kept for a year", async ({ request }) => {
  let source: string | undefined;
  // After a spec that broke the database, the first home page can still wait on a load that request left behind.
  await expect(async () => {
    const html = (await (await request.get("/")).text()).replaceAll("&amp;", "&");
    [, source] = /\/_next\/image\?url=(%2F(?:assets|landing)%2F[^&"\s]+\.(?:jpe?g|png|webp))&w=\d+&q=75/.exec(html) ?? [];
    expect(source, "the home page offers a resized photo").toBeTruthy();
  }).toPass({ timeout: 20_000 });
  const res = await request.get(`/_next/image?url=${source}&w=256&q=75`, { headers: { accept: "image/webp" } });
  expectServedByStart(res as never);
  expect([res.status(), res.headers()["content-type"], res.headers()["cache-control"]]).toEqual([200, "image/webp", "public, max-age=31536000, immutable"]);
  const original = await request.get(decodeURIComponent(source!));
  expect((await res.body()).length).toBeLessThan((await original.body()).length);
});

test("it fetches nothing from outside", async ({ request }) => {
  expect((await request.get("/_next/image?url=https%3A%2F%2Fexample.com%2Fa.jpg&w=256&q=75")).status()).toBe(400);
});

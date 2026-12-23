import { expect, test } from "@playwright/test";

const SITE = "https://xplorers.a6n.ai";

for (const path of ["/", "/whats-on", "/classes", "/kids", "/families", "/membership", "/contact", "/founder", "/the-place", "/faq"]) {
  test(`public ${path} renders with a title and the site canonical`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    expect(await page.title()).not.toBe("");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE}${path === "/" ? "/" : path}`);
  });
}

test("/api/health is ok and not cached", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toContain("no-store");
});

test("/about redirects 308 to /the-place", async ({ request }) => {
  const res = await request.get("/about", { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers().location).toMatch(/\/the-place$/);
});

test("signed out: /dashboard goes to login with a callbackUrl", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?callbackUrl=(%2F|\/)dashboard/);
});

test("signed out: /me goes to login", async ({ page }) => {
  await page.goto("/me");
  await expect(page).toHaveURL(/\/login/);
});

test("signed out: /api/notifications is 401", async ({ request }) => {
  expect((await request.get("/api/notifications")).status()).toBe(401);
});

import { expect, test } from "@playwright/test";

// Next streams these redirects inside a 200 (the /me loading boundary), TanStack answers 308: assert where the browser goes.
test.describe("old customer links", () => {
  test("land on the new page, keeping what they carried", async ({ page }) => {
    for (const [old, to] of [
      ["/me/deliveries?month=2026-12&sub=abc", "/me?month=2026-12&sub=abc"],
      ["/me/meals?date=2026-12-07", "/me?action=pick&trip=2026-12-07"],
      ["/me/trial", "/me/renew"],
    ] as const) {
      const arrived = page.waitForURL((url) => `${url.pathname}${url.search}` === to, { waitUntil: "commit" });
      await page.goto(old, { waitUntil: "commit" });
      await arrived;
    }
  });

  test("send a signed-out visitor to sign in, with the way back", async ({ playwright, baseURL }) => {
    const anonymous = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const res = await anonymous.get("/me/deliveries?month=2026-12", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toContain(`/login?callbackUrl=${encodeURIComponent("/me/deliveries?month=2026-12")}`);
    await anonymous.dispose();
  });

  test("send staff to the dashboard", async ({ playwright, baseURL }) => {
    const staff = await playwright.request.newContext({ baseURL, storageState: "e2e/.auth/admin.json" });
    const res = await staff.get("/me/trial", { maxRedirects: 0 });
    expect(res.headers().location).toMatch(/\/dashboard$/);
    await staff.dispose();
  });
});

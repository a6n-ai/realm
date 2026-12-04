import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("FAQ page", () => {
  test("renders in the public shell with its search tags, and hydrates cleanly", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
    await page.goto("/faq", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Before you order.");
    await expect(page).toHaveTitle(/Tiffin Service FAQ/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/faq$/);
    await expect(page.locator("footer").getByText("Delivering across the GTA")).toBeVisible();
    await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("loads again on the client without losing the page", async ({ page, baseURL }) => {
    test.skip(!baseURL?.includes("8788"), "the TanStack router");
    await page.goto("/faq", { waitUntil: "networkidle" });
    const data = page.waitForResponse((r) => r.url().includes("/_serverFn/"));
    await page.evaluate(() => (window as unknown as { __tgRouter: { invalidate(): Promise<void> } }).__tgRouter.invalidate());
    expect((await data).status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Before you order.");
  });

  test("a link into the app loads in full, and Back returns", async ({ page, baseURL }) => {
    await page.goto("/faq", { waitUntil: "networkidle" });
    await page.evaluate(() => ((window as { __stayed?: boolean }).__stayed = true));
    await page.locator("footer").getByRole("link", { name: "Support" }).click();
    await expect(page).toHaveURL(/\/login/);
    // A full load: the public stylesheet and its window are gone.
    expect(await page.evaluate(() => (window as { __stayed?: boolean }).__stayed)).toBeUndefined();
    // The TanStack Worker does not serve sign-in yet: e2e/start/site.spec.ts checks the arriving stylesheet.
    if (!baseURL?.includes("8788")) await expect(page.locator("input").first()).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Before you order.");
  });
});

import path from "node:path";
import { expect, test } from "@playwright/test";
import { extractSeo } from "../../scripts/seo-diff";
import { expectServedByStart } from "../helpers/served-by";

// What only the TanStack Worker does: the public URL is the route, and the Host picks the site.
const START = "http://localhost:8788";
// Built stylesheet names without their hash; a hash can hold a dash, so match the front.
const sheets = (page: import("@playwright/test").Page) =>
  page.locator("link[rel=stylesheet]").evaluateAll((l) => l.flatMap((x) => /\/(fonts|public|app|health)-/.exec(x.getAttribute("href")!)?.[1] ?? []));

test.describe("public sites on the TanStack Worker", () => {
  test("a search engine reads the same page as from the Next build", async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
    const read = async (base: string) => {
      const res = await ctx.get(`${base}/faq`);
      const { headers: _headers, ...seo } = extractSeo(await res.text(), new Headers(res.headers()), res.status());
      return seo;
    };
    expect(await read(START)).toEqual(await read("http://localhost:8787"));
    await ctx.dispose();
  });

  test("health. is HealthGrab, the main host is TiffinGrab", async ({ page }) => {
    await page.goto(`${START}/faq`);
    await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(1);
    await expect(page.locator("[data-site=healthgrab]")).toHaveCount(0);
    expectServedByStart(await page.goto("http://health.localhost:8788/faq"));
    await expect(page.locator("[data-site=healthgrab]")).toHaveCount(1);
    await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(0);
    await expect(page.locator("footer")).toContainText("HealthGrab by TiffinGrab");
    expect(await sheets(page)).toEqual(expect.arrayContaining(["public", "health"]));
  });

  test("a link from a public page to the dashboard arrives with the app's stylesheet", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });
    const page = await ctx.newPage();
    await page.goto(`${START}/faq`, { waitUntil: "networkidle" });
    expect(await sheets(page)).toContain("public");
    await page.evaluate(() => ((window as { __stayed?: boolean }).__stayed = true));
    await page.locator('header a[href^="/dashboard"]').first().click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => (window as { __stayed?: boolean }).__stayed)).toBeUndefined();
    expect(await sheets(page)).toContain("app");
    expect(await sheets(page)).not.toContain("public");
    await ctx.close();
  });
});

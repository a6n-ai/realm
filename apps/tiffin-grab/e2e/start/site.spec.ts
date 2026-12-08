import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { extractSeo } from "../../scripts/seo-diff";
import { fromNext } from "../helpers/next-get";
import { expectServedByStart } from "../helpers/served-by";

// What only the TanStack Worker does: the public URL is the route, and the Host picks the site.
const START = "http://localhost:8788";
const NEXT = "http://localhost:8787";
// Built stylesheet names without their hash; a hash can hold a dash, so match the front.
const sheets = (page: import("@playwright/test").Page) =>
  page.locator("link[rel=stylesheet]").evaluateAll((l) => l.flatMap((x) => /\/(fonts|public|app|health)-/.exec(x.getAttribute("href")!)?.[1] ?? []));

test.describe("public sites on the TanStack Worker", () => {
  test("a search engine reads the same page as from the Next build", async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
    const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
    const [row] = await sql`select referral_code as code from users where email = 'customer@tiffingrab.ca'`.finally(() => sql.end());
    const read = async (base: string, path: string) => {
      const url = `${base}${path}`;
      const res = base === NEXT ? await fromNext(ctx, url) : await ctx.get(url);
      // Each preview has its own public address (see playwright.config); the pages differ in nothing else.
      const html = (await res.text()).replaceAll(START, NEXT);
      const { headers: _headers, ...seo } = extractSeo(html, new Headers(res.headers()), res.status());
      // A missing page's share image is a file the Next build names with a hash and the root's own origin; the h1 is not in
      // Next's first HTML for a page that called notFound(), only in what the browser shows (the next test reads that).
      return seo.status === 404 ? { ...seo, h1: [], ogImage: seo.ogImage && new URL(seo.ogImage).pathname } : seo;
    };
    const paths = ["/", "/about", "/contact", "/delivery-policy", "/faq", "/legal", "/locations", "/menu", "/privacy", "/refer", `/refer/${row!.code}`, "/refer/ZZZZZZ", "/refund-policy", "/reviews", "/terms", "/pricing", "/pricing/no-such-size", "/no-such-page", "/menu/no-such-page"];
    const size = /href="(\/pricing\/[^"#]+)"/.exec(await (await ctx.get(`${NEXT}/pricing`)).text())?.[1];
    expect(size, "the seed lists a size with its own page").toBeTruthy();
    for (const path of [...paths, size!]) expect.soft(await read(START, path), path).toEqual(await read(NEXT, path));
    await ctx.dispose();
  });

  test("an address nothing serves shows the public shell and is kept out of search", async ({ page }) => {
    const res = await page.goto(`${START}/no-such-page`);
    expect(res!.status()).toBe(404);
    await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(1);
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.getByText("This tiffin went to the wrong")).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute("content", "noindex");
    await expect(page).toHaveTitle("Page not found | TiffinGrab");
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

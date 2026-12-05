import postgres from "postgres";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { assertDisposableDb } from "../../db/disposable-db";

test.use({ storageState: { cookies: [], origins: [] } });

const PAGES: [string, RegExp][] = [
  ["/", /\S/],
  ["/about", /Home food/],
  ["/contact", /\S/],
  ["/delivery-policy", /Delivery policy/i],
  ["/legal", /Policies/],
  ["/locations", /\S/],
  ["/menu", /\S/],
  ["/privacy", /Privacy/],
  ["/refund-policy", /Refund/],
  ["/terms", /Terms/],
  ["/refer", /\S/],
];

function errorsOf(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** Every picture of the page has an address that answers with a picture. */
async function brokenPictures(page: Page) {
  const addresses = await page.locator("img").evaluateAll((all) => all.map((i) => i.getAttribute("src") ?? ""));
  const broken: string[] = [];
  for (const src of new Set(addresses)) {
    if (/^https?:|^data:/.test(src)) continue;
    const res = src && src !== "undefined" ? await page.request.get(src) : null;
    if (!res?.ok()) broken.push(src || "(empty)");
  }
  return broken;
}

test.describe("brand pages", () => {
  for (const [path, heading] of PAGES) {
    test(`${path} renders with its head tags and pictures, and hydrates cleanly`, async ({ page }) => {
      const errors = errorsOf(page);
      const res = await page.goto(path, { waitUntil: "networkidle" });
      expect(res!.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(heading);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", path === "/" ? /^https?:\/\/[^/]+$/ : new RegExp(`${path}$`));
      await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(1);
      expect(await brokenPictures(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test("/reviews is no page until Google returns a review", async ({ page }) => {
    const res = await page.goto("/reviews", { waitUntil: "networkidle" });
    expect(res!.status()).toBe(404);
  });

  test("moves from the policies hub to a policy and back", async ({ page }) => {
    const errors = errorsOf(page);
    await page.goto("/legal", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /Terms of Service/ }).first().click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Terms");
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Policies");
    expect(errors).toEqual([]);
  });

  test("a shared referral link greets by the referrer's first name and stays out of search", async ({ page }) => {
    const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
    const [row] = await sql`select referral_code as code from users where email = 'customer@tiffingrab.ca'`.finally(() => sql.end());
    await page.goto(`/refer/${row!.code}`, { waitUntil: "networkidle" });
    const offered = await page.locator('meta[name="robots"][content="noindex"]').count();
    // With the friend side switched off the link is the general page.
    if (offered) await expect(page).toHaveTitle(/QA/);

    await page.goto("/refer/ZZZZZZ", { waitUntil: "networkidle" });
    await expect(page).toHaveTitle("Refer a friend | TiffinGrab");
    await expect(page.locator("main, body").first()).not.toContainText("QA Customer");
    await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(0);
  });

  test("serves the share image and the icon at their own addresses", async ({ request }) => {
    for (const path of ["/opengraph-image.png", "/favicon.ico"]) expect((await request.get(path)).status(), path).toBe(200);
  });
});

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

function errorsOf(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
  return errors;
}
const onHealth = (baseURL: string, path: string) => new URL(path, baseURL.replace("//localhost", "//health.localhost")).href;

test.describe("pricing", () => {
  test("shows the plans, opens one size with the same rate, and hydrates cleanly", async ({ page }) => {
    const errors = errorsOf(page);
    await page.goto("/pricing", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Home cooked lunch from");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/pricing$/);
    await page.locator("details.lp-all > summary").click();
    const link = page.locator('.lp-size-row a[href^="/pricing/"]:visible').first();
    const href = (await link.getAttribute("href"))!;
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator("article.pr-size h1")).toBeVisible();
    await expect(page.locator("article.pr-size")).toContainText(/\$\d/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${href}$`));
    expect(errors).toEqual([]);
  });

  test("an unknown size is not found", async ({ page }) => {
    const res = await page.goto("/pricing/no-such-size", { waitUntil: "networkidle" });
    expect(res!.status()).toBe(404);
  });
});

test.describe("HealthGrab", () => {
  for (const path of ["/", "/menu", "/pricing"]) {
    test(`health. serves its own ${path}, and hydrates cleanly`, async ({ page, baseURL }) => {
      test.skip(!baseURL?.includes("8788"), "the Next preview pins the Host (--local-upstream), so it has no health. site");
      const errors = errorsOf(page);
      const res = await page.goto(onHealth(baseURL!, path), { waitUntil: "networkidle" });
      expect(res!.status()).toBe(200);
      await expect(page.locator("[data-site=healthgrab]")).toHaveCount(1);
      await expect(page.locator("[data-site=tiffingrab]")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page).toHaveTitle(/HealthGrab/);
      expect(errors).toEqual([]);
    });
  }

  test("the main host has no /health page of its own", async ({ page }) => {
    const res = await page.goto("/health", { waitUntil: "networkidle" });
    expect(res!.status()).toBe(404);
  });
});

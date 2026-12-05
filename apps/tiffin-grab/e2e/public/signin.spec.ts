import { expect, test } from "@playwright/test";
import { adminCreds } from "../helpers/auth";
import { LoginPage } from "../pages/login.page";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("sign-in pages", () => {
  test("signs in by password and lands on the callback", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) errors.push(m.text()); });
    await page.goto(`/login?callbackUrl=${encodeURIComponent("/dashboard/orders?q=zz")}`, { waitUntil: "networkidle" });
    await expect(page).toHaveTitle(/Sign in/);
    const login = new LoginPage(page);
    await login.switchToPassword();
    await login.email().fill(adminCreds().email);
    await login.password().fill(adminCreds().password);
    await login.submit().click();
    await expect(page).toHaveURL(/\/dashboard\/orders\?q=zz/, { timeout: 30_000 });
    await page.goto("/login");
    await expect(page).toHaveURL(/\/dashboard\/?$/);
    expect(errors).toEqual([]);
  });

  test("keeps old addresses working and shows the other sign-in screens", async ({ page }) => {
    await page.goto("/lock");
    await expect(page).toHaveURL(/\/login/);
    const signup = await page.request.get("/signup?ref=AB12", { maxRedirects: 0 });
    expect([307, 308]).toContain(signup.status());
    expect(signup.headers().location).toContain("/subscribe?ref=AB12");
    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/verify-email");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/magic-link?t=forged");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('meta[name="referrer"][content="no-referrer"]')).toHaveCount(1);
  });
});

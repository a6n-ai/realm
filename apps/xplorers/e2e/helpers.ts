import { expect, type Page } from "@playwright/test";

export const admin = () => ({ email: "admin@e2e.test", password: process.env.E2E_ADMIN_PASSWORD! });
export const family = () => ({ email: "family@e2e.test", password: process.env.E2E_FAMILY_PASSWORD! });

/** Password sign-in through the form. Sign-in is rate limited (3 per 10s), so a spec signs in once. */
export async function signInWithPassword(page: Page, creds: { email: string; password: string }, callbackUrl: string, landed: RegExp) {
  await page.goto(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  // A tap before hydration would post the form natively; wait for the app to be live.
  await page.waitForLoadState("networkidle");
  if (!(await page.getByLabel("Password", { exact: true }).isVisible())) {
    await page.getByRole("button", { name: "Sign in with a password instead" }).click();
  }
  await page.getByLabel("Email").fill(creds.email);
  await page.getByLabel("Password", { exact: true }).fill(creds.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(landed, { timeout: 30_000 });
}

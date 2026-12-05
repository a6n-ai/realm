import { expect, test } from "@playwright/test";
import { adminCreds } from "../helpers/auth";

test.describe("signed-in staff on the auth pages", () => {
  test("is sent on from login and set-password, and sees their own email on no-access", async ({ page }) => {
    for (const path of ["/login", "/set-password"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/dashboard\/?$/);
    }
    await page.goto("/no-access");
    await expect(page.getByText(adminCreds().email)).toBeVisible();
  });
});

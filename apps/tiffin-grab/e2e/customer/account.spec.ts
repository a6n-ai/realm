import { expect, test } from "@playwright/test";
import { failures, openHydrated as open } from "../helpers/hydrated";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

test.describe("customer account", () => {
  test("keeps the page and the typed text while the next section loads", async ({ page }) => {
    const errors = failures(page);
    await open(page, "/me/account?section=profile");
    const name = page.getByLabel("Name", { exact: true });
    await name.fill("Typed and not saved");
    await slowPageData(page);
    await page.getByRole("navigation", { name: "Account sections" }).getByRole("link", { name: /Notifications/ }).click();
    expect(await stayedVisible(page, name, 1_500)).toBe(true);
    await expect(name).toHaveValue("Typed and not saved");
    await expect(page).toHaveURL(/section=notifications/);
    await expect(name).toBeHidden({ timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("shows the default for an unknown section", async ({ page }) => {
    await page.goto("/me/account?section=nope");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("account");
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  });

  test("shows the referral code, and hydrates cleanly", async ({ page }) => {
    const errors = failures(page);
    await open(page, "/me/refer");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("earn coins");
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

import { expect, test } from "@playwright/test";
import { admin, signInWithPassword } from "./helpers";

test("admin signs in, reaches the dashboard, saves a setting and a useActionState form", async ({ page }) => {
  await signInWithPassword(page, admin(), "/dashboard", /\/dashboard/);
  await expect(page.getByRole("main")).toBeVisible();

  // Plain action with a refresh: the general settings save persists across a reload.
  await page.goto("/dashboard/settings/general");
  await page.waitForLoadState("networkidle");
  const option = page.getByRole("option", { name: "America/Toronto" });
  // A click before the select hydrates is lost: click until the list is open.
  await expect(async () => {
    await page.getByRole("combobox").first().click();
    await expect(option).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await option.click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole("combobox").first().innerText();
  }).toContain("America/Toronto");

  // useActionState form: an out-of-range cap shows the error, a valid one shows "Saved.".
  await page.goto("/dashboard/catalog/discounts");
  await page.waitForLoadState("networkidle");
  const cap = page.getByLabel("Max % off per booking");
  const form = page.locator("form", { has: cap });
  // Browser validation would stop the submit before the action runs.
  await form.evaluate((f: HTMLFormElement) => (f.noValidate = true));
  await cap.fill("150");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Cap must be a number between 0 and 100." })).toBeVisible();
  await cap.fill("40");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Max % off per booking")).toHaveValue("40");
});

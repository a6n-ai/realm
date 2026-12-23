import { expect, test } from "@playwright/test";
import { family, signInWithPassword } from "./helpers";

test("family signs in by password, lands on /me and opens the booking page", async ({ page }) => {
  await signInWithPassword(page, family(), "/me", /\/me(\/|$|\?)/);
  await expect(page.getByRole("main")).toBeVisible();

  await page.goto("/me/book");
  await expect(page.getByRole("heading", { name: "Pick a class" })).toBeVisible();

  // A family has no console: /dashboard sends it back to /me.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/me(\/|$|\?)/);
});

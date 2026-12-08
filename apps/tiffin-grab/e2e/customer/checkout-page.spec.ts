import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

const MEAL = "4 Item Thali — Regular";

// A tap before the wizard has hydrated does nothing, so press Next again until the next step is there.
async function advanceTo(page: Page, heading: string) {
  const target = page.getByRole("heading", { name: heading });
  const skipExtras = page.getByRole("button", { name: "Skip extras" });
  await expect(async () => {
    if (await skipExtras.isVisible()) await skipExtras.click({ timeout: 3_000 });
    if (!(await target.isVisible())) await page.getByRole("button", { name: "Next", exact: true }).click({ timeout: 3_000 });
    await expect(target).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

test.describe("checkout for a signed-in customer", () => {
  test("opens with the plan picked before signing in, up to the payment choice", async ({ page, context }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const signedIn = await context.cookies();
    await context.clearCookies();
    await page.goto("/subscribe", { waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Analytics question" }).getByRole("button", { name: "No" }).click({ timeout: 3_000 }).catch(() => {});
    await page.getByRole("radio", { name: "Pure Vegetarian" }).click();
    await page.getByRole("button", { name: /^See all sizes/ }).click();
    await page.getByRole("button", { name: new RegExp(MEAL) }).click();
    await advanceTo(page, "Tap the days you eat.");
    await advanceTo(page, "When do you start?");
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(page.getByRole("heading", { name: "Save your plan." })).toBeVisible();

    await context.addCookies(signedIn);
    await page.goto("/checkout", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(MEAL).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("$50.00").first()).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    expect(errors).toEqual([]);
  });
});

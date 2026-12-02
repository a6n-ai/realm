import { test, expect } from "../fixtures";

/**
 * Quick renew: /me/renew is one prefilled Plan screen under the same single top bar as checkout;
 * "Continue" opens the Delivery step in place (same URL, no page load) with the default address picked,
 * the bar unmoved, and the total the customer saw is the total Delivery shows.
 * Runs as the seeded e2e customer, whose non-trial plan comes from `pnpm test:e2e:setup`
 * (scripts/seed-e2e-plan.ts). A missing quick screen is a failure, never a skip.
 */
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`Quick renew: Plan to Delivery on one page (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/me/renew");
    const next = page.getByRole("button", { name: "Continue to checkout", exact: true });
    await expect(next, "quick renew screen did not render (stepper or error instead?)").toBeVisible({ timeout: 45_000 });

    await expect(page.getByRole("heading", { name: "Renew your plan." })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Start date/ })).toBeVisible();
    // One top bar only: the app's logo bar (cutoff, wallet) steps aside in the flow.
    await expect(page.locator("header.sticky")).toHaveCount(1);
    await expect(next).toBeEnabled({ timeout: 30_000 });
    // The total the customer saw on the Plan screen is the total Delivery shows.
    // Desktop shows the order panel; the phone shows the amount on the "Price details" bar instead.
    const total = async () => {
      const bar = page.getByRole("button", { name: /Price details/ });
      const text = (await bar.count()) ? await bar.first().innerText() : await page.locator("body").innerText();
      return text.match(/(?:Total\s*)?\$([\d,]+\.\d{2})/)?.[1];
    };
    const seen = await total();
    expect(seen, "the order total is not on the Plan screen").toBeTruthy();

    await next.click();
    await expect(page).toHaveURL(/\/me\/renew$/);
    await expect(page.getByRole("heading", { name: /where should we deliver/i })).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("header.sticky")).toHaveCount(1);
    expect(await total()).toBe(seen);
  });
}

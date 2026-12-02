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
    // Desktop shows the order panel with a "Total" row. The phone Plan screen has no total yet, only the price bar
    // ("Maharaja Thali · $14.00/tiffin"), which is what must stay the same when Delivery opens in place.
    const bar = page.getByText(/\$[\d,]+\.\d{2}\s*\/\s*tiffin/).first();
    const total = async () => {
      const lines = (await page.locator("body").innerText()).split("\n").map((l) => l.trim());
      const at = lines.findIndex((l) => /^Total\b/.test(l));
      if (at >= 0) return `total ${`${lines[at]} ${lines[at + 1] ?? ""}`.match(/\$([\d,]+\.\d{2})/)?.[1]}`;
      return `bar ${(await bar.isVisible()) ? await bar.innerText() : ""}`;
    };
    const barBefore = (await bar.isVisible()) ? await bar.boundingBox() : null;
    const seen = await total();
    expect(seen, "neither an order total nor the price bar is on the Plan screen").toMatch(/\d/);

    await next.click();
    await expect(page).toHaveURL(/\/me\/renew$/);
    await expect(page.getByRole("heading", { name: /where should we deliver/i })).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("header.sticky")).toHaveCount(1);
    expect(await total()).toBe(seen);
    // On the phone the price bar stays where it was when the step changes in place.
    if (name === "phone" && barBefore) expect(await bar.boundingBox()).toEqual(barBefore);
  });
}

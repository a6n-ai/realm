import { test, expect } from "../fixtures";
import { AdminShell, LeadSheet } from "../pages/admin.shell";
import { testPhone } from "../helpers/phone";
import { openHydrated } from "../helpers/hydrated";

test.describe("admin interactive flows (desktop)", () => {
  test("sidebar exposes primary hub links", async ({ page }) => {
    await page.goto("/dashboard");
    const shell = new AdminShell(page);
    await shell.expectNav();
    await expect(shell.link("Inquiries")).toHaveAttribute("href", "/dashboard/inquiries");
    await expect(shell.link("Orders")).toHaveAttribute("href", "/dashboard/orders");
    await expect(shell.link("Settings")).toHaveAttribute("href", "/dashboard/settings");
  });

  test("New inquiry: a name or phone is enough to save, and More details adds email and the meal interest", async ({ page }) => {
    const sheet = new LeadSheet(page);
    await sheet.openNewInquiry();
    const save = sheet.root.getByRole("button", { name: /^save$/i });
    await expect(save).toBeDisabled();

    await sheet.root.getByPlaceholder("e.g. Priya Sharma").fill("E2E Inquiry");
    await expect(save).toBeEnabled();

    await sheet.root.getByRole("button", { name: /more details/i }).click();
    await expect(sheet.root.locator('input[type="email"]')).toBeVisible();
    // Diet comes before the plan details, so converting to an order does not ask again.
    await expect(sheet.root.getByText("Diet", { exact: true })).toBeVisible();
    await expect(sheet.root.getByText("Veg", { exact: true })).toBeVisible();
    await expect(sheet.root.getByText("Non-veg", { exact: true })).toBeVisible();
  });

  test("New order opens the sheet with customer search, source pills and a disabled Continue", async ({ page }) => {
    await openHydrated(page, "/dashboard/orders");
    await page.getByRole("button", { name: /new order/i }).click();

    const sheet = new LeadSheet(page);
    await sheet.expectOpen();
    await expect(sheet.root.getByPlaceholder(/search existing customer/i)).toBeVisible();
    await expect(sheet.root.getByRole("button", { name: /manual/i })).toBeVisible();
    await expect(sheet.continue()).toBeDisabled();
  });

  test("New order needs both a phone and an email, unlike an inquiry", async ({ page }) => {
    await openHydrated(page, "/dashboard/orders");
    await page.getByRole("button", { name: /new order/i }).click();
    const sheet = new LeadSheet(page);
    await sheet.expectOpen();
    const needed = sheet.root.getByText(/^Still needed:/);

    await sheet.root.getByPlaceholder("e.g. Priya Sharma").fill("E2E Needs Contact");
    await expect(needed).toContainText("phone");
    await expect(needed).toContainText("valid email");
    await expect(sheet.continue()).toBeDisabled();

    const tel = sheet.root.locator('input[type="tel"]').first();
    await tel.click();
    await tel.pressSequentially(testPhone(), { delay: 20 });
    await tel.blur();
    await expect(needed).not.toContainText("phone");
    await expect(needed).toContainText("valid email");
    await expect(sheet.continue()).toBeDisabled();

    await sheet.root.locator('input[type="email"]').fill(`e2e-needs-${Date.now()}@example.com`);
    await expect(needed).not.toContainText("valid email");
  });

  test("New customer requires email before save", async ({ page }) => {
    await page.goto("/dashboard/customers");
    await page.getByRole("button", { name: /new customer/i }).click();

    const sheet = new LeadSheet(page);
    await sheet.expectOpen();
    await expect(sheet.root.getByText(/email/i).first()).toBeVisible();
    await expect(sheet.root.getByRole("button", { name: /^save$/i })).toBeDisabled();
  });

  test("Settings cards open each admin settings area", async ({ page, expectHealthy }) => {
    const cards = [
      ["General", "general"],
      ["Lead sources", "lead-sources"],
      ["Owner assignment", "owner-assignment"],
      ["Meal types", "meal-types"],
      ["Plugin marketplace", "integrations"],
      ["Taxes", "payments/checkout-rules"],
    ];
    for (const [label, slug] of cards) {
      await page.goto("/dashboard/settings");
      await expectHealthy(page, "Settings");
      const card = page.locator(`a[href="/dashboard/settings/${slug}"]`).first();
      await expect(card, label).toContainText(new RegExp(label, "i"));
      await card.click();
      await expect(page).toHaveURL(new RegExp(`/dashboard/settings/${slug}`), { timeout: 30_000 });
      await expect(page.locator("body")).not.toContainText(/something went wrong/i);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    }
  });

  test("Catalog index links into dishes", async ({ page, expectHealthy }) => {
    await page.goto("/dashboard/catalog");
    await expectHealthy(page, "Catalog");
    await page.getByRole("link", { name: /dishes/i }).first().click();
    await expectHealthy(page, /Dish/i);
  });
});

import { expect, test } from "@playwright/test";
import path from "node:path";

// The TanStack dashboard layout: the same shell, sidebar and breadcrumbs as the Next one, behind the same session gate.
const START = "http://localhost:8788";
const PAGE = "/dashboard/notifications/analytics";

test.describe("dashboard shell on the TanStack Worker", () => {
  test("an admin gets the sidebar, breadcrumbs and clock around the page", async ({ page }) => {
    await page.goto(`${START}${PAGE}`);
    const sidebar = page.locator('[data-sidebar="sidebar"]').locator("visible=true").first();
    // Notifications sits in the Engage group, so the sidebar shows that group and Settings, not the top-level pages.
    for (const name of [/^Notifications/, /^Customer groups/, /^Settings/]) await expect(sidebar.getByRole("link", { name })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(/Notifications/);
    await expect(sidebar.getByText("Cutoff", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Total queued").first()).toBeVisible();
  });

  test("the layout's data never carries the signed-in user's row", async ({ page }) => {
    const bodies: string[] = [];
    page.on("response", async (res) => {
      if (res.url().includes("/_serverFn/")) bodies.push(await res.text().catch(() => ""));
    });
    const response = await page.goto(`${START}${PAGE}`);
    await expect(page.getByText("Total queued").first()).toBeVisible({ timeout: 30_000 });
    const everything = [await response!.text(), ...bodies].join("\n");
    expect(everything).not.toMatch(/pinHash|passwordHash|stripeCustomerId/);
  });

  test("a customer is sent to their own app, not shown the shell", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(process.cwd(), "e2e/.auth/customer.json") });
    const page = await ctx.newPage();
    await page.goto(`${START}${PAGE}`);
    await expect(page).toHaveURL(/\/me\b/);
    await expect(page.getByText("Total queued")).toHaveCount(0);
    await ctx.close();
  });
});

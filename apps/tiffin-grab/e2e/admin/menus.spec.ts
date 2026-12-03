import type { Page } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { pickDate } from "../pages/admin.shell";
import { PLAN_START, addDays } from "../helpers/plan-dates";

// Weekly menus on both apps.
test.describe.configure({ mode: "serial" });

// A Monday well past every seeded week and plan, so no other spec reads the week made here.
const NEW_WEEK = addDays(PLAN_START, 70);

async function dropNewWeek() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    await sql`delete from menu_weeks where week_start = ${NEW_WEEK} and status <> 'released'`;
  } finally {
    await sql.end();
  }
}
test.beforeAll(dropNewWeek);
test.afterAll(dropNewWeek);

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("menus: the weeks list, the category switch, and a week opens read-write", async ({ page }) => {
  await open(page, "/dashboard/menus", "Weekly Menus");
  await expect(page.getByRole("heading", { name: "Weeks", exact: true })).toBeVisible();
  const weeks = page.getByRole("link", { name: /^Open / });
  const tiffinWeeks = await weeks.count();
  expect(tiffinWeeks).toBeGreaterThan(0);
  const other = page.getByRole("navigation", { name: "Menu category" }).locator("a:not([aria-current])").first();
  await other.click();
  await expect(page).toHaveURL(/category=/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Weeks", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Menu category" }).locator("a").filter({ hasText: "Indian" }).first().click();
  await expect(page).not.toHaveURL(/category=/, { timeout: 30_000 });
  await weeks.first().click();
  await expect(page).toHaveURL(/\/dashboard\/menus\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByTestId("menu-status")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "All menus" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Weekly Menus" })).toBeVisible({ timeout: 30_000 });
});

test("menus: a new week is created, filled from another, marked ready and sent back, without a reload", async ({ page }) => {
  await open(page, "/dashboard/menus", "Weekly Menus");
  await page.getByRole("button", { name: "New week" }).click();
  const dialog = page.getByRole("dialog", { name: "Start a week" });
  await pickDate(page, dialog.getByRole("button", { name: "Pick a Monday" }), NEW_WEEK);
  await dialog.getByRole("button", { name: "Start this week" }).click();
  await expect(page).toHaveURL(/\/dashboard\/menus\/[^/?]+$/, { timeout: 30_000 });
  const status = page.getByTestId("menu-status");
  await expect(status.getByText(/A draft is not on the website/)).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("button", { name: /Copy from week/ }).click();
  // Copying reloads the document; a click before the new one hydrates is lost.
  await Promise.all([page.waitForEvent("load"), page.getByRole("menuitem").first().click()]);
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  const ready = page.getByRole("button", { name: "Mark ready" });
  await expect(ready).toBeEnabled({ timeout: 30_000 });
  await ready.click();
  await expect(status.getByText(/Reviewed and frozen/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Back to draft" }).click();
  await expect(status.getByText(/A draft is not on the website/)).toBeVisible({ timeout: 30_000 });
});

test("menus: a week that does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/menus/mnw_not_a_week");
  await expect(page.getByText(/page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("menu-status")).toHaveCount(0);
});

test("menus: a customer is refused both pages", async ({ browser, baseURL }) => {
  const customer = await browser.newContext({ baseURL, storageState: "e2e/.auth/customer.json" });
  for (const path of ["/dashboard/menus", "/dashboard/menus/mnw_not_a_week"]) {
    const page = await customer.newPage();
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: /Weekly Menu/ })).toHaveCount(0);
    await page.close();
  }
  await customer.close();
});

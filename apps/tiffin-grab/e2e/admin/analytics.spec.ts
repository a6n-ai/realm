import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

const settle = (page: Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true }).filter({ visible: true }).first();
const shown = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first();

test("the index lands on the overview, which streams its figures", async ({ page }) => {
  await page.goto("/dashboard/analytics");
  await expect(page).toHaveURL(/\/dashboard\/analytics\/overview/, { timeout: 30_000 });
  await expect(heading(page, "Analytics")).toBeVisible({ timeout: 30_000 });
  for (const label of ["Net revenue", "Active subscriptions", "Customer status", "Day by day"]) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, "What share of trials became a plan?")).toBeVisible();
});

test("revenue streams every section and switches the payments tab", async ({ page }) => {
  await page.goto("/dashboard/analytics/revenue?range=last-30");
  for (const label of ["Tax held", "Net collected", "Revenue calendar", "Needs review"]) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /refresh/i }).filter({ visible: true }).first()).toBeVisible();
  await settle(page);
  await page.getByRole("tab", { name: "By method" }).filter({ visible: true }).click();
  await expect(page.getByRole("tab", { name: "By method" }).filter({ visible: true })).toHaveAttribute("aria-selected", "true");
});

test("a date change under slow data keeps the tabs on screen", async ({ page }) => {
  await page.goto("/dashboard/analytics/revenue");
  await expect(shown(page, "Tax held")).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  const tab = page.getByRole("link", { name: "Overview", exact: true }).filter({ visible: true }).first();
  await page.getByRole("combobox", { name: "Date presets" }).filter({ visible: true }).click();
  await page.getByRole("option", { name: "Last 7 days" }).click();
  expect(await stayedVisible(page, tab)).toBe(true);
  await expect(page).toHaveURL(/range=last-7/);
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  await expect(shown(page, "Tax held")).toBeVisible({ timeout: 30_000 });
});

test("a hidden franchise shows the way back and no figures", async ({ page }) => {
  await page.goto("/dashboard/analytics/revenue?org=org_nobody");
  await expect(page.getByText("Franchise not available").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Tax held", { exact: true }).filter({ visible: true })).toHaveCount(0);
});

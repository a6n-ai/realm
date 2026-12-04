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

test("operations streams its delivery figures", async ({ page }) => {
  await page.goto("/dashboard/analytics/operations");
  for (const label of ["Total deliveries", "Deliveries calendar", "Route load per driver", "Delivery status"]) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
});

test("products switches the plan split between revenue and tiffins", async ({ page }) => {
  await page.goto("/dashboard/analytics/products?range=last-12m");
  for (const label of ["Tiffins delivered", "Sales by plan and size", "What sells?", "Most-picked dishes"]) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
  const tiffins = page.getByRole("tab", { name: "Tiffins", exact: true }).filter({ visible: true }).first();
  await expect(tiffins).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await tiffins.click();
  await expect(tiffins).toHaveAttribute("aria-selected", "true");
});

test("profitability opens the cost assumptions and closes them unchanged", async ({ page }) => {
  await page.goto("/dashboard/analytics/profitability");
  for (const label of ["Revenue earned", "Net profit", "Orders by week"]) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
  const edit = page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).first();
  await expect(edit).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await edit.click();
  const form = page.getByRole("dialog").filter({ visible: true });
  await expect(form.getByRole("spinbutton").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
});

for (const [tab, labels] of [
  ["customers", ["Active customers", "Signups calendar", "Subscription status", "Top cities"]],
  ["leads", ["Total leads", "Lead stages", "Source performance", "Renewals by round"]],
  ["employees", ["Revenue owned", "Reps ranked by revenue", "Per-rep breakdown"]],
  ["complaints", ["Total complaints", "Complaints calendar", "Customers with repeat complaints"]],
] as const) {
  test(`${tab} streams its figures`, async ({ page }) => {
    await page.goto(`/dashboard/analytics/${tab}?range=last-12m`);
    for (const label of labels) await expect(shown(page, label)).toBeVisible({ timeout: 30_000 });
    // A section that fails late replaces the whole tab, so the figures must still be there once it settles.
    await settle(page);
    await expect(shown(page, labels[0])).toBeVisible();
  });
}

test("a hidden franchise shows the way back and no figures", async ({ page }) => {
  await page.goto("/dashboard/analytics/revenue?org=org_nobody");
  await expect(page.getByText("Franchise not available").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Tax held", { exact: true }).filter({ visible: true })).toHaveCount(0);
});

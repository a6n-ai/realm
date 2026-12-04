import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The Inquiries list, its two views and the import page, on both apps. Read only.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("inquiries: bare landing is mine, a search and the view switch under slow data keep the page", async ({ page }) => {
  await page.goto("/dashboard/inquiries");
  await expect(page).toHaveURL(/\/dashboard\/inquiries\?owner=me$/, { timeout: 30_000 });
  const title = page.getByRole("heading", { level: 1, name: "Inquiries", exact: true }).filter({ visible: true });
  await expect(title).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Took plan/trial", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  const search = page.getByPlaceholder(/search/i).filter({ visible: true }).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await settle(page);

  await slowPageData(page);
  await search.click();
  await search.pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search)).toBe(true);
  await expect(search).toHaveValue("a");
  await expect(page).toHaveURL(/[?&]q=a/, { timeout: 30_000 });
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  await settle(page);

  const renewals = page.getByRole("tab", { name: "Renewals", exact: true });
  await renewals.click();
  await expect(page).toHaveURL(/view=renewals/, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /^To renew/ }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Next renewals", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(title).toBeVisible();
});

test("inquiries: the Renewals crumb lands on the view, and the import page opens", async ({ page }) => {
  await page.goto("/dashboard/inquiries/renewals");
  await expect(page).toHaveURL(/\/dashboard\/inquiries\?view=renewals$/, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /^To renew/ }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });

  await page.goto("/dashboard/inquiries/import");
  await expect(page.getByRole("heading", { level: 1, name: "Import inquiries", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
});

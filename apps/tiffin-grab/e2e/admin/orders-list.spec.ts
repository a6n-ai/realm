import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The Orders list and its views, on both apps. Read only.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("orders: a search under slow data keeps the box, and the views switch", async ({ page }) => {
  await page.goto("/dashboard/orders");
  const title = page.getByRole("heading", { level: 1, name: "Orders", exact: true }).filter({ visible: true });
  await expect(title).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Running plans", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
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

  for (const [tab, url, card] of [[/^Payment review/, /view=payment/, "Amount owed"], [/^Missed/, /view=missed/, "Missed days"], [/^Look out for/, /view=lookout/, "Flagged orders"]] as const) {
    await page.getByRole("tab", { name: tab }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(url, { timeout: 30_000 });
    await expect(page.getByText(card, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(title).toBeVisible();
  }
});

test("orders: the old Ending soon bookmark lands on Renewals", async ({ page }) => {
  await page.goto("/dashboard/orders?view=ending");
  await expect(page).toHaveURL(/\/dashboard\/renewals\?ending=2/, { timeout: 30_000 });
});

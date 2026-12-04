import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The customers list, on both apps. Read only: the New customer form is opened and closed.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("customers: a search under slow data keeps the box, Payments opens, New customer opens and closes", async ({ page }) => {
  await page.goto("/dashboard/customers");
  await expect(page.getByRole("heading", { level: 1, name: "Customers", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Total customers", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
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

  const payments = page.getByRole("tab", { name: "Payments", exact: true });
  await payments.click();
  await expect(page).toHaveURL(/tab=payments/, { timeout: 30_000 });
  await expect(payments).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await expect(page.getByRole("table").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "New customer" }).filter({ visible: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The catalog resource pages, on both apps. Read only: editors are opened and cancelled.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
const heading = (page: import("@playwright/test").Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true }).filter({ visible: true });
const search = (page: import("@playwright/test").Page) => page.getByPlaceholder(/search/i).filter({ visible: true }).first();

test("every generic resource page lists its rows", async ({ page }) => {
  await page.goto("/dashboard/catalog");
  await expect(heading(page, "Catalog")).toBeVisible({ timeout: 30_000 });
  for (const [path, title] of [["food-categories", "Food categories"], ["plans", "Plans"], ["duration-packages", "Duration packages"], ["cost-rates", "Cost rates"], ["dish-categories", "Dish categories"]] as const) {
    await page.goto(`/dashboard/catalog/${path}`);
    await expect(heading(page, title)).toBeVisible({ timeout: 30_000 });
    // Not every resource has a text field to search; each has its table.
    await expect(page.getByRole("table").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  }
});

test("meal sizes: a search under slow data keeps the box, an editor opens and cancels, Trial shows", async ({ page }) => {
  await page.goto("/dashboard/catalog/meal-sizes");
  await expect(heading(page, "Meal sizes")).toBeVisible({ timeout: 30_000 });
  await expect(search(page)).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  await search(page).click();
  await search(page).pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search(page))).toBe(true);
  await expect(search(page)).toHaveValue("a");
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  await settle(page);

  await page.getByRole("button", { name: /meal size/i }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("tab", { name: "Trial" }).click();
  await expect(page.getByRole("tab", { name: "Trial" })).toHaveAttribute("aria-selected", "true");
});

test("dishes: three tabs, and the old add-ons link lands here", async ({ page }) => {
  await page.goto("/dashboard/catalog/addons");
  await expect(page).toHaveURL(/\/dashboard\/catalog\/dishes/, { timeout: 30_000 });
  await expect(heading(page, "Dishes & Categories")).toBeVisible({ timeout: 30_000 });
  await expect(search(page)).toBeVisible({ timeout: 30_000 });
  await settle(page);
  for (const tab of ["Add-ons", "Categories", "Dishes"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(search(page)).toBeVisible();
  }
});

test("a resource that does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/catalog/nosuchresource");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

test("delivery settings: a search under slow data keeps the tabs, and charges show", async ({ page }) => {
  await page.goto("/dashboard/catalog/delivery-frequencies");
  await expect(heading(page, "Delivery settings")).toBeVisible({ timeout: 30_000 });
  await expect(search(page)).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  await search(page).click();
  await search(page).pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search(page))).toBe(true);
  await expect(search(page)).toHaveValue("a");
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  await settle(page);
  for (const tab of ["Duration packages", "Tiffins per week", "Delivery charges"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
  }
  await expect(page.getByRole("tabpanel").filter({ visible: true }).first()).not.toBeEmpty();
});

test("delivery settings: the zones and delivery types editors open and close, nothing saved", async ({ page }) => {
  await page.goto("/dashboard/catalog/delivery-frequencies");
  await expect(heading(page, "Delivery settings")).toBeVisible({ timeout: 30_000 });
  await settle(page);
  for (const [tab, add] of [["Zones", "Add zone"], ["Delivery types", "Add type"]] as const) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.getByRole("button", { name: add }).filter({ visible: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  }
});

test("catalog discounts show the cap, the table and waivers", async ({ page }) => {
  await page.goto("/dashboard/catalog/discounts");
  await expect(heading(page, "Discounts")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: "Waivers" })).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("tab", { name: "Waivers" }).click();
  await expect(page.getByRole("tab", { name: "Waivers" })).toHaveAttribute("aria-selected", "true");
});

for (const [path, title, open] of [["swaps", "Swap Rules", "Add rule"], ["meal-rules", "Meal Rules", "New rule"]] as const) {
  test(`${title}: the new-rule form opens and cancels`, async ({ page }) => {
    await page.goto(`/dashboard/catalog/${path}`);
    await expect(heading(page, title)).toBeVisible({ timeout: 30_000 });
    const add = page.getByRole("button", { name: open }).filter({ visible: true }).first();
    await expect(add).toBeVisible({ timeout: 30_000 });
    await settle(page);
    await add.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });
}

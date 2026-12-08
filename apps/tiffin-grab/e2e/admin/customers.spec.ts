import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The customers list and record, on both apps. Read only: forms are opened and closed.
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

test("customer record: overview and tabs, the old payments link, an unknown id", async ({ page }) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select u.public_id as id, u.name from users u join orders o on o.user_id = u.id where u.role = 'user' and u.name <> '' limit 1`.finally(() => sql.end());
  expect(row, "the seed has a customer with an order").toBeTruthy();
  const base = `/dashboard/customers/${row!.id}`;
  const title = page.getByRole("heading", { level: 1, name: row!.name, exact: true }).filter({ visible: true });

  await page.goto(base);
  await expect(title).toBeVisible({ timeout: 30_000 });
  for (const text of ["Lifetime spend", "Total paid", "Customer since"]) {
    await expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  }
  await settle(page);
  for (const [tab, url, text] of [["Addresses", /\/addresses$/, "Saved addresses"], ["Renewals", /\/renewals$/, /Plans|No plans yet/], ["Overview", /customers\/[^/]+$/, "Customer since"]] as const) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page).toHaveURL(url, { timeout: 30_000 });
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(title).toBeVisible();
  }

  for (const [tab, url, text] of [["Orders & payments", /\/orders$/, "Delivery addresses"], ["Referrals", /\/referrals$/, "Friends referred"], ["Wallet", /\/wallet$/, "Wallet ledger"], ["Activity", /\/activity$/, /Every change on this customer/]] as const) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page).toHaveURL(url, { timeout: 30_000 });
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(title).toBeVisible();
  }

  await page.goto(`${base}/payments?status=active`);
  await expect(page).toHaveURL(/\/orders\?status=active$/, { timeout: 30_000 });
  await expect(page.getByText("Active orders", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  const exportLink = page.getByRole("button", { name: "Export" }).or(page.getByRole("link", { name: "Export" })).filter({ visible: true }).first();
  await expect(exportLink).toHaveAttribute("href", /payments\/export\?status=active$/);

  await page.goto("/dashboard/customers/usr_nope");
  await expect(page.getByText(/tiffin went to the wrong|page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

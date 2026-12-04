import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { customerCreds } from "../helpers/auth";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The Renewals desk and one customer's renewals, on both apps. Read only: nothing is sent or changed.
test.describe.configure({ mode: "serial" });

let customer: { id: string; name: string; phone: string | null };

test.beforeAll(async () => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    const [row] = await sql<(typeof customer)[]>`
      select u.public_id as id, o.full_name as name, u.phone from orders o join users u on u.id = o.user_id
      where u.email = ${customerCreds().email} and o.status <> 'cancelled' order by o.created_at desc limit 1`;
    customer = row!;
  } finally {
    await sql.end();
  }
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("renewals: cards, the plan list, and a customer's page with a renew link on this site", async ({ page }) => {
  // A search spans every date, so the seeded plan shows whatever month it ends in.
  await page.goto(`/dashboard/renewals?q=${encodeURIComponent(customer.name)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Renewals" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Not renewed").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("columnheader", { name: "Wallet" })).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("link", { name: customer.name }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/renewals/customers/${customer.id}`), { timeout: 30_000 });
  await expect(page.getByText("Plan history", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Follow-up", { exact: true }).first()).toBeVisible();
  // The link the customer receives names a site, not a bare path.
  if (customer.phone) await expect(page.locator('a[href*="wa.me"]').first()).toHaveAttribute("href", /Renew%20here%3A%20https?%3A%2F%2F[^&]+%2Fme%2Frenew/);
});

test("the renewed-customers tab opens while its data is slow", async ({ page }) => {
  await page.goto("/dashboard/renewals");
  await expect(page.getByRole("tab", { name: "Renewed customers" })).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  await page.getByRole("tab", { name: "Renewed customers" }).click();
  await expect(page.getByText("Customers who renewed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: "Renewed customers" })).toHaveAttribute("aria-selected", "true");
});

test("a search under slow data keeps the box, its focus and the text", async ({ page }) => {
  await page.goto("/dashboard/renewals");
  const search = page.getByPlaceholder(/^Search.*…$/).filter({ visible: true }).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  await search.click();
  await search.pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search)).toBe(true);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("a");
  await expect(page).toHaveURL(/[?&]q=a/, { timeout: 30_000 });
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
});

test("a customer who does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/renewals/customers/usr_nosuchcustomer");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

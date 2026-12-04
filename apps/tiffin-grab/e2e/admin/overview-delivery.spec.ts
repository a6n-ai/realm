import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";

// Delivery charges, the stat cards demo and the /dashboard/go short link, on both apps.
test("delivery charges: the base charge saves; /dashboard/delivery leads there", async ({ page }) => {
  await page.goto("/dashboard/delivery");
  await expect(page).toHaveURL(/\/dashboard\/delivery\/charges$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Delivery charges" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("button", { name: "Edit base charge" }).click();
  // Saved unchanged: a changed charge would move the prices other specs expect.
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Base delivery charge updated.").first()).toBeVisible({ timeout: 30_000 });
});

test("design index: the shared components show", async ({ page }) => {
  await page.goto("/dashboard/design");
  await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Card variants", { exact: true })).toBeVisible();
});

test("design stats: the demo cards show", async ({ page }) => {
  await page.goto("/dashboard/design/stats");
  await expect(page.getByRole("heading", { level: 1, name: "Stat cards demo" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Active subscriptions").first()).toBeVisible();
});

test("go: a delivery id or an order id leads to that order's deliveries; an unknown id is not found", async ({ page, browser, baseURL }) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select d.public_id as delivery, o.public_id as order from deliveries d join orders o on o.id = d.order_id limit 1`.finally(() => sql.end());
  expect(row, "the seed has a delivery").toBeTruthy();
  for (const id of [row!.delivery, row!.order]) {
    // Not followed: the order page is not ported yet, so on the TanStack preview nothing serves it.
    const res = await page.request.get(`/dashboard/go/${id}`, { maxRedirects: 0 });
    expect(res.status(), `redirect for ${id}`).toBe(307);
    expect(res.headers()["location"]).toContain(`/dashboard/orders/${row!.order}?tab=deliveries`);
  }
  // The same callers are refused: a customer never learns the order behind an id.
  const customer = await browser.newContext({ baseURL, storageState: "e2e/.auth/customer.json" });
  const refused = await customer.request.get(`/dashboard/go/${row!.delivery}`, { maxRedirects: 0 });
  expect(refused.headers()["location"] ?? "").not.toContain("/dashboard/orders/");
  expect(await refused.text()).not.toContain(row!.order);
  await customer.close();
  await page.goto("/dashboard/go/dlv_nope");
  await expect(page.getByText(/page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

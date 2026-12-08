import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// One order's record, on both apps. Read only: the dialog is opened and closed.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("order record: tabs switch without reloading the order, a dialog opens and closes, an unknown id", async ({ page }, info) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  // No Stripe payment: viewing an order with one asks Stripe for its state.
  const [row] = await sql`select o.public_id as id, o.full_name as name from orders o
    where o.status = 'active' and o.user_id is not null and o.organization_id is not null and o.look_out_at is null
      and not exists (select 1 from payments p where p.order_id = o.id and p.method = 'stripe')
    order by o.id limit 1`.finally(() => sql.end());
  expect(row, "the seed has a running order").toBeTruthy();

  await page.goto(`/dashboard/orders/${row!.id}`);
  const title = page.getByRole("heading", { level: 1, name: row!.name, exact: true }).filter({ visible: true });
  await expect(title).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Plan & schedule", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);

  await slowPageData(page);
  const loads: string[] = [];
  // The order's own loader names it in its address; the sign-in gate also runs on a URL change and does not.
  page.on("request", (r) => { if (r.url().includes("/_serverFn/") && r.url().includes(row!.id)) loads.push(r.url()); });
  for (const [tab, url, text] of [["Deliveries", /tab=deliveries/, /Pick a day to edit its meal/], ["Payments", /tab=payments/, /Verify or reject claims/], ["Activity", /tab=activity/, /Every change on this order/], ["Overview", /orders\/[^?]+$/, /Snapshot taken at checkout/]] as const) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(url, { timeout: 30_000 });
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(title).toBeVisible();
  }
  expect(await stayedVisible(page, title, 1_000)).toBe(true);
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  if (info.project.name === "admin-start") {
    expect(loads, "a tab switch reloads nothing").toEqual([]);
    // The control for the line above: a week change does reload the order.
    await page.evaluate(() => window.history.replaceState(null, "", "?tab=deliveries&week=2030-01-07"));
    await expect.poll(() => loads.length, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(title).toBeVisible();
  }

  await page.getByRole("button", { name: "Look out for", exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.goto("/dashboard/orders/ord_nope");
  await expect(page.getByText(/tiffin went to the wrong|page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

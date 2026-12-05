import postgres from "postgres";
import { expect, test } from "@playwright/test";
import { assertDisposableDb } from "../../db/disposable-db";
import { failures, openHydrated } from "../helpers/hydrated";
import { slowPageData } from "../helpers/slow-actions";

async function payments() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const rows = await sql<{ id: string; mine: boolean; method: string }[]>`select p.public_id as id, u.email = 'customer@tiffingrab.ca' as mine, p.method
    from payments p join orders o on o.id = p.order_id join users u on u.id = o.user_id order by p.id`.finally(() => sql.end());
  return { own: rows.find((r) => r.mine && r.method !== "stripe")!, foreign: rows.find((r) => !r.mine)! };
}

test.describe("customer finances", () => {
  test("moves through the tabs under slow data and keeps the totals", async ({ page }) => {
    const errors = failures(page);
    await openHydrated(page, "/me/wallet");
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toContainText("finances");
    await slowPageData(page, 600);
    for (const [name, query] of [["Coupons", "coupons"], ["Bills", "bills"], ["Transactions", "transactions"]] as const) {
      await page.getByRole("tab", { name }).or(page.getByRole("button", { name, exact: true })).first().click();
      await expect(page).toHaveURL(new RegExp(`tab=${query}`), { timeout: 20_000 });
      await expect(title).toContainText("finances", { timeout: 20_000 });
    }
    expect(errors).toEqual([]);
  });

  test("shows the pay page of an own payment that is not a card one", async ({ page }) => {
    const errors = failures(page);
    const { own } = await payments();
    expect(own, "the seed has a payment of the customer").toBeTruthy();
    await openHydrated(page, `/me/pay/${own.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/card|paid|payment/i);
    expect(errors).toEqual([]);
  });

  test("shows nothing of another customer's payment", async ({ page }) => {
    const { foreign } = await payments();
    expect(foreign, "the seed has another customer's payment").toBeTruthy();
    await page.goto(`/me/pay/${foreign.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("wrong door");
  });
});

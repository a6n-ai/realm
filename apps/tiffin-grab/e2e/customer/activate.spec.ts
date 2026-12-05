import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";

/** One order of the signed-in customer and one of somebody else. */
async function orderIds() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    const [own] = await sql`select o.deployment_id as id from orders o join users u on u.id = o.user_id where u.email = 'customer@tiffingrab.ca' order by o.id limit 1`;
    const [theirs] = await sql`select o.deployment_id as id from orders o join users u on u.id = o.user_id where u.email <> 'customer@tiffingrab.ca' order by o.id limit 1`;
    return { own: own!.id as string, theirs: theirs!.id as string };
  } finally {
    await sql.end();
  }
}

test.describe("activation page", () => {
  test("shows the customer their own order and nobody else's", async ({ page }) => {
    const { own, theirs } = await orderIds();
    await page.goto(`/activate/${own}`);
    await expect(page.getByText(own)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto(`/activate/${theirs}`);
    await expect(page.getByText(/wrong\s*door/i).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(theirs);
  });

  test("sends a signed-in customer from subscribe to their own order page", async ({ page }) => {
    await page.goto("/subscribe");
    await expect(page).toHaveURL(/\/me\/renew/);
  });
});

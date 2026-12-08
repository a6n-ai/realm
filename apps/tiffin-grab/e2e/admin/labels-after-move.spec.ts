import path from "node:path";
import { expect, test } from "../fixtures";
import { PLAN_START, addDays, esc, longDay, shortDay, weekFor } from "../helpers/plan-dates";

/**
 * After the customer moves a delivery, admin Daily labels must:
 * - drop the customer from the old date packing sheet
 * - include them on the new date packing sheet
 * The spec makes the move itself, on a day no other spec uses.
 */
test("daily labels follow a moved delivery to the new date", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(180_000);
  // Wednesday of the second week, Thursday on the -start run: no other spec moves them (both builds run against one database).
  const day = weekFor(info.project.name);
  const fromDate = addDays(PLAN_START, 9 + day);
  const toDate = addDays(PLAN_START, 30 + day);
  const monday = addDays(PLAN_START, 7);

  const customerCtx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, storageState: path.join(process.cwd(), "e2e/.auth/customer.json") });
  try {
    const customer = await customerCtx.newPage();
    await customer.goto(`/me?week=${monday}&trip=${fromDate}`);
    await expect(customer.getByRole("heading", { name: /Hi,/i })).toBeVisible({ timeout: 45_000 });
    await customer.getByRole("button", { name: new RegExp(esc(longDay(fromDate)), "i") }).first().click();
    await customer.getByRole("button", { name: /^Move$/i }).or(customer.getByRole("button", { name: /Move to another day/i })).first().click();
    const sheet = customer.getByRole("dialog", { name: /Move /i });
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    for (let i = 0; i < 6; i++) {
      const target = sheet.getByRole("button", { name: new RegExp(esc(longDay(toDate)), "i") });
      if (await target.count()) {
        await target.first().click();
        break;
      }
      await sheet.getByRole("button", { name: "Next week" }).first().click();
    }
    const confirm = sheet.getByRole("button", { name: new RegExp(`Move to ${esc(shortDay(toDate))}`, "i") });
    await expect(confirm).toBeEnabled({ timeout: 10_000 });
    await confirm.click();
    await expect(sheet).toBeHidden({ timeout: 20_000 });
  } finally {
    await customerCtx.close();
  }

  await page.goto(`/dashboard/labels?date=${fromDate}`);
  await expect(page.getByRole("heading", { name: /Daily labels/i })).toBeVisible({ timeout: 45_000 });
  // Old date: the moved source is skipped, so QA must not appear on the packing sheet
  await expect(page.getByText(/QA Customer/i)).toHaveCount(0);

  await page.goto(`/dashboard/labels?date=${toDate}`);
  await expect(page.getByRole("heading", { name: /Daily labels/i })).toBeVisible({ timeout: 45_000 });
  // New date: the make-up delivery is scheduled, so QA appears on the packing sheet
  await expect(page.getByText(/QA Customer/i).first()).toBeVisible({ timeout: 20_000 });
});

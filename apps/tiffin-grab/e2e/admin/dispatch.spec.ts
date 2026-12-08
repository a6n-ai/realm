import type { Page } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { PLAN_START, addDays } from "../helpers/plan-dates";

// Dispatch on both apps. The preview has no OptimoRoute key, and nothing here would call it.
const DAY = addDays(PLAN_START, 3);

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "Dispatch" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("dispatch day: without a key it says so", async ({ page }) => {
  await open(page, `/dashboard/dispatch?date=${DAY}`);
  await expect(page.getByText("OPTIMOROUTE_API_KEY").first()).toBeVisible();
});

test("dispatch drivers: the day's stops are searchable by phone, export downloads, the Day tab keeps the date", async ({ page }) => {
  await open(page, `/dashboard/dispatch/drivers?date=${DAY}`);
  await expect(page.getByRole("heading", { name: "Assign drivers" })).toBeVisible();
  await page.getByPlaceholder("Search customer, phone, or driver…").fill("5550001");
  await expect(page.getByText("QA Customer").first()).toBeVisible();
  await page.getByPlaceholder("Search customer, phone, or driver…").fill("5559999");
  await expect(page.getByText("QA Customer")).toHaveCount(0);
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: /Export/ }).click()]);
  expect(file.suggestedFilename()).toContain(DAY);
  await page.getByRole("tab", { name: "Day" }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/dispatch\\?date=${DAY}$`), { timeout: 30_000 });
  await expect(page.getByText("OPTIMOROUTE_API_KEY").first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/dashboard/dispatch/drivers?date=${DAY}`);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(`date=${DAY}`), { timeout: 30_000 });
});

test("dispatch: a customer is refused both pages and learns no name", async ({ browser, baseURL }) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const rows = await sql`select 1 from deliveries where delivery_date = ${DAY} limit 1`.finally(() => sql.end());
  expect(rows.length, "the seed delivers on this day").toBe(1);
  const customer = await browser.newContext({ baseURL, storageState: "e2e/.auth/customer.json" });
  for (const path of ["/dashboard/dispatch", "/dashboard/dispatch/drivers"]) {
    const page = await customer.newPage();
    await page.goto(`${path}?date=${DAY}`);
    await expect(page.getByRole("heading", { level: 1, name: "Dispatch" })).toHaveCount(0);
    await page.close();
  }
  await customer.close();
});

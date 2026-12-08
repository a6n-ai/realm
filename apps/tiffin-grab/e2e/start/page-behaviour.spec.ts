import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { START_URL } from "../helpers/parity";

test.use({ baseURL: START_URL, storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });

/** The staff gate answers with the signed-in user's id and nothing else, so its reply is the one short body naming it. */
function watchGate(page: Page) {
  const gates: string[] = [];
  page.on("response", async (res) => {
    if (!res.url().includes("/_serverFn/")) return;
    const body = await res.text().catch(() => "");
    if (body.length < 200 && body.includes("userId")) gates.push(res.url());
  });
  return gates;
}

/** A click before React reaches the link loads a whole page, which would hide what this spec counts. */
const hydrated = (page: Page, name: RegExp) =>
  expect.poll(() => page.getByRole("link", { name }).first().evaluate((a) => Object.keys(a).some((k) => k.startsWith("__reactProps"))), { timeout: 20_000 }).toBe(true);

test("moving between dashboard pages does not ask the staff gate again while the layout is fresh", async ({ page }) => {
  const gates = watchGate(page);
  await page.goto("/dashboard/orders");
  await hydrated(page, /^Inquiries/);
  gates.length = 0;
  await page.getByRole("link", { name: /^Inquiries/ }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/inquiries/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  await hydrated(page, /^Customers/);
  await page.getByRole("link", { name: /^Customers/ }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/customers/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
  expect(gates).toEqual([]);
});

test("hovering a link that would write something writes nothing", async ({ browser }) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select referral_code as code from users where email = 'customer@tiffingrab.ca'`.finally(() => sql.end());
  // A visitor, not staff: /subscribe sends a signed-in customer on, and the cookie is the visitor's.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/_serverFn/") && asked.push(r.url()));
  await page.goto(`/refer/${row!.code}`);
  const link = page.locator('a[href="/subscribe"]:visible').first();
  await expect(link).toBeVisible();
  await page.waitForFunction(() => Boolean((window as { __tgRouter?: unknown }).__tgRouter));
  // Calls the page makes for itself on load land after the router exists, so let a slow runner finish them before counting.
  await page.waitForTimeout(2_000);
  const before = (await context.cookies()).map((c) => c.name).sort();
  asked.length = 0;
  await link.hover();
  await page.waitForTimeout(1_500);
  expect(asked).toEqual([]);
  expect((await context.cookies()).map((c) => c.name).sort()).toEqual(before);
  // Loading a link early is a router option, so this one pin covers /subscribe?ref= (its loader sets the referral
  // cookie) and /unsubscribe (its loader writes the opt-out) alike.
  expect(await page.evaluate(() => (window as { __tgRouter?: { options: { defaultPreload?: unknown } } }).__tgRouter?.options.defaultPreload)).toBeFalsy();
  await context.close();
});

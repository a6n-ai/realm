import path from "node:path";
import { openDb, type Sql } from "../helpers/db";
import { expect, test, type Page } from "@playwright/test";

// A database error must not reach the browser with its SQL: Next's production build hid it, TanStack sends the message.
const GENERIC = "Something went wrong. Please try again.";
const LEAK = /Failed query|does not exist|no such (table|column)|SQLITE_|D1_ERROR|e2e_gone|from "|select "|not a list of action arguments/;

// This project signs in as the admin; the address is named here because the other projects default to the same preview.
test.use({ baseURL: "http://localhost:8788", storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });

let restore: (() => Promise<void>) | null = null;
// A hook, not a finally: a test that times out never reaches its own cleanup, and the database is shared.
test.afterEach(async () => {
  await restore?.();
  restore = null;
});

/** Renames a column of the throwaway database away until the test ends. */
async function breakColumn(table: string, column: string) {
  const sql = openDb();
  await sql`alter table ${sql(table)} rename column ${sql(column)} to e2e_gone`;
  restore = () => sql`alter table ${sql(table)} rename column e2e_gone to ${sql(column)}`.then(() => sql.end());
}

// SQLite reads an unknown double-quoted name in a single-table select as a string, so a renamed column can answer instead of failing; a missing table always fails.
async function breakTable(table: string) {
  const sql = openDb();
  await sql`alter table ${sql(table)} rename to e2e_gone`;
  restore = () => sql`alter table e2e_gone rename to ${sql(table)}`.then(() => sql.end());
}

// A bridged action is a POST server function.
const actionReply = (page: Page) => page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST", { timeout: 30_000 });

test("a page whose loader fails shows no database text", async ({ page }) => {
  await breakColumn("holidays", "name");
  const res = await page.goto("/dashboard/settings/holidays");
  expect(res!.headers()["x-served-by"]).toBe("tiffin-grab-start");
  const body = await res!.text();
  expect(body).toContain(GENERIC);
  expect(body).not.toMatch(LEAK);
});

test("a failed action and a refused input answer with the generic sentence", async ({ page }) => {
  await page.goto("/dashboard");
  const add = page.getByRole("button", { name: "Add Inquiries" });
  // A shortcut pressed before the page hydrates is lost, so press until the panel is there.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(add).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await breakTable("delivery_zones");
  const [reply] = await Promise.all([actionReply(page), add.click()]);
  const body = await reply.text();
  expect(body).toContain(GENERIC);
  expect(body).not.toMatch(LEAK);
  await expect(page.getByText(GENERIC).first()).toBeVisible();

  // The same action with a body its validator refuses.
  const sent = reply.request();
  const { "content-type": _type, "content-length": _length, ...headers } = await sent.allHeaders();
  const refused = await page.request.post(sent.url(), { headers: Object.fromEntries(Object.entries(headers).filter(([k]) => !k.startsWith(":"))), multipart: { stray: "1" } });
  const answer = await refused.text();
  expect(answer).toContain(GENERIC);
  expect(answer).not.toMatch(LEAK);
});

// Handlers outside the shared `handler()` wrapper (receipts, files, public v1, mcp) throw straight to the server-route dispatcher.
test("a route handler that fails on a database error answers with no database text", async ({ request }) => {
  const sql = openDb();
  const [order] = await sql`select public_id from orders limit 1`.finally(() => sql.end());
  // A column only the receipt reads: the public pages share one in-flight load of orders figures.
  await breakColumn("orders", "address_unit");
  const res = await request.get(`/api/receipts/${order!.public_id}`);
  expect(res.status()).toBeGreaterThanOrEqual(500);
  expect(await res.text()).not.toMatch(LEAK);
});

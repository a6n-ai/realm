import { randomBytes } from "node:crypto";
import { openDb, type Sql } from "../helpers/db";
import { test, expect } from "../fixtures";

// Customer groups on both apps. The spec saves its own group through the wizard and removes it. Nothing is emailed and
// no coins are given.
test.describe.configure({ mode: "serial" });

async function withDb<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = openDb();
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const stamp = randomBytes(4).toString("hex");
const name = `E2E group ${stamp}`;
let path = "";

test.afterAll(async () => {
  await withDb(async (sql) => {
    const groups = await sql`select id, contact_list_public_id as list from coin_grant_groups where name = ${name}`;
    for (const g of groups) {
      await sql`delete from customer_group_actions where group_id = ${g.id}`;
      await sql`delete from coin_grant_group_members where group_id = ${g.id}`;
      await sql`delete from coin_grant_groups where id = ${g.id}`;
      if (!g.list) continue;
      await sql`delete from contact_list_member where list_id in (select id from contact_list where public_id = ${g.list})`;
      await sql`delete from contact_list where public_id = ${g.list}`;
    }
  });
});

test("an old /new link opens the wizard on the list, and a saved group opens its own page", async ({ page }) => {
  await page.goto("/dashboard/customer-groups/new");
  await expect(page).toHaveURL(/\/dashboard\/customer-groups\?new=1$/, { timeout: 30_000 });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Find customers" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await dialog.getByRole("button", { name: "Find customers" }).click();
  // With many customers the result list has its own paging "Next"; the wizard's is the last one.
  await dialog.getByRole("button", { name: "Next", exact: true }).last().click({ timeout: 30_000 });
  await dialog.getByLabel("Group name").fill(name);
  await dialog.getByRole("button", { name: "Save group" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customer-groups\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  path = new URL(page.url()).pathname;
});

test("a group page: removing a member updates the list without a reload", async ({ page }) => {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  const removes = page.getByRole("button", { name: /^Remove / });
  await expect(removes.first()).toBeVisible({ timeout: 30_000 });
  // A big group pages at 25, so the count can stay put after a removal: check that the removed member is gone.
  const first = removes.first();
  const label = (await first.getAttribute("aria-label")) ?? (await first.innerText());
  await first.click();
  await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0, { timeout: 30_000 });
});

test("the list finds the group by name; closing the wizard clears its flag", async ({ page }) => {
  await page.goto(`/dashboard/customer-groups?q=${stamp}`);
  await expect(page.getByRole("heading", { level: 1, name: "Customer groups" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("button", { name: "New group" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto(`/dashboard/customer-groups?q=${stamp}&new=1`);
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(`\\?q=${stamp}$`), { timeout: 30_000 });
});

test("a group that does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/customer-groups/cgg_nosuchgroup");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

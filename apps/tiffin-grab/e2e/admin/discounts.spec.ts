import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { adminCreds, customerCreds } from "../helpers/auth";

// The five discount tabs, on both apps. The coupons and the redemption are inserted and removed here. The writes are
// revoking the inserted staff code, and switching one coupon kind off and on again.
test.describe.configure({ mode: "serial" });

async function withDb<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const stamp = randomBytes(4).toString("hex").toUpperCase();
const manual = `E2EM${stamp}`;
const staffCode = `E2ES${stamp}`;
let policyWasUnset = false;

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const now = Date.now();
    const [app] = await sql`select discount_policy is null as unset from app limit 1`;
    policyWasUnset = app!.unset as boolean;
    await sql`
      insert into coupons (public_id, created_at, updated_at, code, kind, name, value_pct)
      values (${`cpn_e2em${stamp}`}, ${now}, ${now}, ${manual}, 'percentage', ${`E2E coupon ${stamp}`}, '5')`;
    const [issued] = await sql`
      insert into coupons (public_id, created_at, updated_at, code, kind, name, value_amount, max_redemptions, owner_user_id)
      select ${`cpn_e2es${stamp}`}, ${now}, ${now}, ${staffCode}, 'rep_code', 'E2E staff code', '1.23', 2, id from users where email = ${adminCreds().email}
      returning id`;
    await sql`
      insert into coupon_redemptions (public_id, created_at, coupon_id, user_id, order_id, amount_applied, organization_id)
      select ${`cpr_e2e${stamp}`}, ${now}, ${issued!.id}, o.user_id, o.id, '1.23', o.organization_id
      from orders o join users u on u.id = o.user_id where u.email = ${customerCreds().email} order by o.created_at desc limit 1`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    await sql`delete from coupon_redemptions where public_id = ${`cpr_e2e${stamp}`}`;
    await sql`delete from coupons where code in ${sql([manual, staffCode])}`;
    if (policyWasUnset) await sql`update app set discount_policy = null`;
  });
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("discounts opens on the logs, keeping the query, and lists the redemption with its customer", async ({ page }) => {
  await page.goto(`/dashboard/discounts?q=${staffCode}`);
  await expect(page).toHaveURL(new RegExp(`/dashboard/discounts/logs\\?q=${staffCode}`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Discounts" })).toBeVisible({ timeout: 30_000 });
  const row = page.getByRole("row").filter({ hasText: staffCode });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText(customerCreds().email);
  await expect(row).toContainText("1.23");
});

test("coupons: the coupon lists, the editor opens and closes, an unknown group is said", async ({ page }) => {
  await page.goto(`/dashboard/discounts/coupons?q=${manual}`);
  await expect(page.getByText(manual).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("button", { name: "New coupon" }).filter({ visible: true }).first().click();
  const editor = page.getByRole("dialog", { name: "New coupon" });
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await page.goto("/dashboard/discounts/coupons?newForGroup=cgg_nosuchgroup");
  await expect(page.getByText(/That customer group was not found/)).toBeVisible({ timeout: 30_000 });
});

test("staff codes: revoking the code shows without a reload; rep allowance lists the staff", async ({ page }) => {
  await page.goto(`/dashboard/discounts/staff-codes?q=${staffCode}`);
  await expect(page.getByText(staffCode).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);
  const revoke = page.getByRole("button", { name: `Revoke ${staffCode}` }).filter({ visible: true });
  await revoke.first().click();
  await expect(revoke).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText("Revoked").filter({ visible: true }).first()).toBeVisible();
  await page.goto("/dashboard/discounts/rep-allowance");
  await expect(page.getByText(adminCreds().email).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
});

test("kinds: a switch saves without a reload, survives one, and is put back", async ({ page }) => {
  await page.goto("/dashboard/discounts/kinds");
  const toggle = page.getByRole("switch").filter({ visible: true }).first();
  const save = page.getByRole("button", { name: "Save kinds" });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await settle(page);
  const was = (await toggle.getAttribute("aria-checked")) === "true";
  for (const wanted of [!was, was]) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", String(wanted));
    await save.click();
    // Disabled again only once the refreshed policy matches the switches.
    await expect(save).toBeDisabled({ timeout: 30_000 });
    await expect(page.getByText("Enabled kinds saved").first()).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect(toggle).toHaveAttribute("aria-checked", String(wanted), { timeout: 30_000 });
    await settle(page);
  }
});

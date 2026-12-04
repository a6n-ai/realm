import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// Templates, logs and the unsubscribed list, on both apps. Rows are inserted and removed here, the outbox row already
// "sent". Nothing is sent: the one write through the UI is clearing the inserted bounce block.
test.describe.configure({ mode: "serial" });

async function withDb<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

const stamp = randomBytes(4).toString("hex");
const recipient = `e2e-log-${stamp}@test.invalid`;
const blocked = `e2e-block-${stamp}@test.invalid`;
let queuedBefore = 0;

const queued = (sql: postgres.Sql) =>
  sql`select (select count(*) from notification_outbox where status <> 'sent') + (select count(*) from relay_outbox) + (select count(*) from relay_block_queue) as n`.then((r) => Number(r[0]!.n));

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const now = Date.now();
    queuedBefore = await queued(sql);
    await sql`
      insert into notification_outbox (public_id, created_at, updated_at, channel, payload, next_attempt_at, status, event, recipient_email)
      values (${`nob_e2e${stamp}`}, ${now}, ${now}, 'email', '{}'::jsonb, ${now}, 'sent', 'order_created', ${recipient})`;
    await sql`
      insert into message_suppression (public_id, created_at, address, channel, reason, scope)
      values (${`msp_e2e${stamp}`}, ${now}, ${blocked}, 'email', 'SES hard bounce', 'all')`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    await sql`delete from notification_outbox where public_id = ${`nob_e2e${stamp}`}`;
    await sql`delete from message_suppression where public_id = ${`msp_e2e${stamp}`}`;
  });
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
const notFound = /tiffin went to the wrong|^not found$/i;

test("notifications opens on the templates, with the bulk templates for someone who may edit", async ({ page }) => {
  await page.goto("/dashboard/notifications");
  await expect(page).toHaveURL(/\/dashboard\/notifications\/templates$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("notification-producing events")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Bulk templates", { exact: true })).toBeVisible();
});

test("a template opens in the editor; an event without templates is not found", async ({ page }) => {
  await page.goto("/dashboard/notifications/templates/order_created");
  await expect(page.getByText("Template content")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("All templates").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /save/i }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/dashboard/notifications/templates/manual_adjustment");
  await expect(page.getByText(notFound).first()).toBeVisible({ timeout: 30_000 });
});

test("logs: the send shows, activity has its own tab, an old suppressed link keeps its query", async ({ page }) => {
  await page.goto(`/dashboard/notifications/logs?q=${stamp}`);
  await expect(page.getByText(recipient).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page).toHaveURL(/\/logs\/activity/, { timeout: 30_000 });
  await expect(page.getByText("Customer activity", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.goto(`/dashboard/notifications/logs/suppressed?q=${stamp}`);
  await expect(page).toHaveURL(new RegExp(`/dashboard/notifications/unsubscribed\\?q=${stamp}`), { timeout: 30_000 });
});

test("a slow search keeps the page painted and the typing in the box", async ({ page }) => {
  await page.goto("/dashboard/notifications/logs");
  const box = page.getByPlaceholder(/^Search notifications/);
  await expect(box.filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await slowPageData(page);
  await box.first().pressSequentially(stamp);
  // The list dims while it waits.
  await expect(page.locator('div[aria-busy="true"]').filter({ visible: true }).first()).toBeVisible({ timeout: 3_000 });
  expect(await stayedVisible(page, box.first())).toBe(true);
  await expect(box.first()).toBeFocused();
  await expect(page.getByText(recipient).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  // Another tab is another page: on TanStack its skeleton still replaces this one while the data is slow.
  if (test.info().project.name !== "admin-start") return;
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.locator("[data-slot=skeleton]").filter({ visible: true }).first()).toBeVisible({ timeout: 10_000 });
});

test("unsubscribed: clearing a bounce block removes the row without a reload; nothing new is queued", async ({ page }) => {
  await page.goto(`/dashboard/notifications/unsubscribed?q=${stamp}`);
  await expect(page.getByText(blocked).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.evaluate(() => void ((window as unknown as { kept: boolean }).kept = true));
  await page.getByRole("button", { name: "Clear block" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Clear this block?" });
  await dialog.getByRole("button", { name: "Clear block" }).click();
  await expect(page.getByText(blocked)).toHaveCount(0, { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  expect(await withDb(queued)).toBe(queuedBefore);
});

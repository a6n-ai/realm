import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// Campaigns and contact lists, on both apps. Rows are inserted and removed here, every outbox row already "sent".
// Nothing is scheduled or sent: the one write through the UI is a new draft, which is removed.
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
const sent = { id: `cmp_e2es${stamp}`, name: `E2E sent ${stamp}` };
const system = { id: `cmp_e2ey${stamp}`, name: `E2E system ${stamp}` };
const list = { id: `cl_e2e${stamp}`, name: `E2E list ${stamp}` };
const recipient = `e2e-${stamp}@test.invalid`;
const member = `e2e-member-${stamp}@test.invalid`;
let draftId = "";
let queuedBefore = 0;

const queued = (sql: postgres.Sql) =>
  sql`select (select count(*) from notification_outbox where status <> 'sent') + (select count(*) from relay_outbox) as n`.then((r) => Number(r[0]!.n));

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const now = Date.now();
    queuedBefore = await queued(sql);
    for (const [row, key] of [[sent, null], [system, `e2e.${stamp}`]] as const) {
      const [campaign] = await sql`
        insert into campaign (public_id, created_at, updated_at, name, channels, audience, status, sent_at, system_key)
        values (${row.id}, ${now}, ${now}, ${row.name}, '{email}', '{}'::jsonb, 'sent', ${now}, ${key})
        returning id`;
      await sql`
        insert into campaign_content (public_id, created_at, updated_at, campaign_id, channel, locale, subject)
        values (${`cc_${row.id}`}, ${now}, ${now}, ${campaign!.id}, 'email', 'en', ${`Subject ${stamp}`})`;
      await sql`
        insert into notification_outbox (public_id, created_at, updated_at, channel, payload, next_attempt_at, status, campaign_id, recipient_email, dedupe_key)
        values (${`nob_${row.id}`}, ${now}, ${now}, 'email', '{}'::jsonb, ${now}, 'sent', ${campaign!.id}, ${recipient}, ${`cmp:${campaign!.id}:week:2026-12-07:${row.id}:email`})`;
    }
    const [inserted] = await sql`
      insert into contact_list (public_id, created_at, updated_at, name, consent_source, consent_at, member_count)
      values (${list.id}, ${now}, ${now}, ${list.name}, 'express_optin', ${now}, 1)
      returning id`;
    await sql`insert into contact_list_member (public_id, created_at, list_id, name, email) values (${`clm_e2e${stamp}`}, ${now}, ${inserted!.id}, 'E2E Member', ${member})`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    const ids = [sent.id, system.id, draftId].filter(Boolean);
    await sql`delete from notification_outbox where campaign_id in (select id from campaign where public_id in ${sql(ids)})`;
    await sql`delete from campaign_content where campaign_id in (select id from campaign where public_id in ${sql(ids)})`;
    await sql`delete from campaign where public_id in ${sql(ids)}`;
    await sql`delete from contact_list_member where public_id = ${`clm_e2e${stamp}`}`;
    await sql`delete from contact_list where public_id = ${list.id}`;
  });
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("campaigns list: the section tabs, the sent campaign and not the system one; the group dialog opens and cancels", async ({ page }) => {
  await page.goto(`/dashboard/notifications/campaigns?q=${stamp}`);
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: "Contact lists" }).first()).toBeVisible();
  await expect(page.getByText(sent.name).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(system.name)).toHaveCount(0);
  await settle(page);
  await page.getByRole("button", { name: "Email a customer group" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Email a customer group" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("new campaign makes one draft and opens its editor; the old /new address lands on the list", async ({ page }) => {
  await page.goto("/dashboard/notifications/campaigns/new");
  await expect(page).toHaveURL(/\/dashboard\/notifications\/campaigns$/, { timeout: 30_000 });
  const create = page.getByRole("button", { name: "New campaign" }).filter({ visible: true }).first();
  await expect(create).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await create.click();
  await expect(page).toHaveURL(/\/campaigns\/(?!new)[^/?]+\?step=content/, { timeout: 30_000 });
  draftId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.locator("[data-campaign-editor]")).toBeVisible({ timeout: 30_000 });
  const drafts = await withDb((sql) => sql`select status, channels from campaign where public_id = ${draftId}`);
  expect(drafts[0]).toMatchObject({ status: "draft", channels: ["email"] });
});

test("a sent campaign: its results, and its logs tab stays open while filtered", async ({ page }) => {
  await page.goto(`/dashboard/notifications/campaigns/${sent.id}`);
  await expect(page.getByRole("heading", { level: 1, name: sent.name })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("tab", { name: "Bulk runs" })).toHaveCount(0);
  await settle(page);
  // The section tabs have a "Logs" link too: this is the campaign's own tab.
  const logs = page.locator('button[role="tab"]', { hasText: /^Logs$/ });
  await logs.click();
  await expect(page.getByText(recipient).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await slowPageData(page);
  await page.getByPlaceholder("Search notifications…").or(page.getByPlaceholder("Search notifications...")).fill("nosuchrecipient");
  expect(await stayedVisible(page, logs)).toBe(true);
  await expect(page).toHaveURL(/q=nosuchrecipient/, { timeout: 30_000 });
  await expect(page.getByText(recipient)).toHaveCount(0, { timeout: 30_000 });
  await expect(logs).toHaveAttribute("aria-selected", "true");
});

test("a system campaign shows its runs; a campaign that does not exist is not found", async ({ page }) => {
  await page.goto(`/dashboard/notifications/campaigns/${system.id}`);
  await expect(page.getByRole("heading", { level: 1, name: system.name })).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("tab", { name: "Bulk runs" }).click();
  await expect(page.getByText(/^Week of /).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/dashboard/notifications/campaigns/cmp_nosuchcampaign");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

test("contact lists: the list, its contact, the add dialog and the import page; nothing new is queued", async ({ page }) => {
  await page.goto(`/dashboard/notifications/contact-lists?q=${stamp}`);
  const link = page.locator(`a[href$="/contact-lists/${list.id}"]`).filter({ visible: true }).first();
  await expect(link).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("button", { name: "Add manually" }).click();
  const dialog = page.getByRole("dialog", { name: "Add contacts by hand" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: list.name })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(member).filter({ visible: true }).first()).toBeVisible();
  await page.goto("/dashboard/notifications/contact-lists/import");
  await expect(page.getByRole("heading", { name: "Import a list" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/dashboard/notifications/contact-lists/cl_nosuchlist");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
  expect(await withDb(queued)).toBe(queuedBefore);
});

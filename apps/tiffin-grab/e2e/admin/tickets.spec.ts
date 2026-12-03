import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { customerCreds } from "../helpers/auth";

// The support queue and one ticket, on both apps. The ticket is inserted and removed here. A reply or a status change
// would queue a message to the customer, so the one write is a priority change, which only staff see.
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
const ticket = `tkt_e2e${stamp}`;
const subject = `E2E ticket ${stamp}`;
const body = `E2E message ${stamp}`;
const other = `tkt_e2f${stamp}`;

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const now = Date.now();
    const [row] = await sql`
      insert into tickets (public_id, created_at, updated_at, raised_by, subject, category, subcategory, organization_id)
      select ${ticket}, ${now}, ${now}, o.user_id, ${subject}, 'general', 'something_else', o.organization_id
      from orders o join users u on u.id = o.user_id where u.email = ${customerCreds().email} order by o.created_at desc limit 1
      returning id, raised_by, organization_id`;
    await sql`
      insert into ticket_messages (public_id, created_at, ticket_id, author_id, author_type, body, organization_id)
      values (${`tms_e2e${stamp}`}, ${now}, ${row!.id}, ${row!.raised_by}, 'customer', ${body}, ${row!.organization_id})`;
    await sql`
      insert into tickets (public_id, created_at, updated_at, raised_by, subject, category, subcategory, organization_id)
      values (${other}, ${now}, ${now}, ${row!.raised_by}, ${`Earlier chat ${stamp}`}, 'general', 'something_else', ${row!.organization_id})`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => void (await sql`delete from tickets where public_id in ${sql([ticket, other])}`));
});

test("support queue: the new ticket lists, a status pill filters it out, search brings it up and opens it", async ({ page }) => {
  await page.goto("/dashboard/tickets");
  await expect(page.getByRole("heading", { level: 1, name: "Tickets" })).toBeVisible({ timeout: 30_000 });
  const link = page.getByRole("link", { name: subject }).filter({ visible: true }).first();
  await expect(link).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /support hours/i })).toBeVisible();
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("button", { name: /^Resolved/ }).first().click();
  await expect(page).toHaveURL(/status=resolved/);
  await expect(page.getByRole("link", { name: subject })).toHaveCount(0, { timeout: 30_000 });
  await page.goto(`/dashboard/tickets?q=${stamp}`);
  await expect(link).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/tickets/${ticket}$`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
});

test("one ticket: the customer, the message and the order show; a priority change appears without a reload", async ({ page }) => {
  await page.goto(`/dashboard/tickets/${ticket}`);
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(body).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: customerCreds().email })).toBeVisible();
  await expect(page.getByText("Current plan")).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(subject) }).first()).toHaveAttribute("aria-current", "page");
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("combobox").filter({ hasText: "Medium" }).click();
  await page.getByRole("option", { name: "High" }).click();
  await expect(page.getByText("Priority: normal → high").first()).toBeVisible({ timeout: 30_000 });
});

test("a typed reply stays behind when another of the customer's chats is opened", async ({ page }) => {
  await page.goto(`/dashboard/tickets/${ticket}`);
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByPlaceholder("Reply to the customer…").fill("never sent");
  await page.getByRole("link", { name: new RegExp(`Earlier chat ${stamp}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Earlier chat ${stamp}` })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByPlaceholder("Reply to the customer…")).toHaveValue("");
});

test("a ticket that does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/tickets/tkt_nosuchticket");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

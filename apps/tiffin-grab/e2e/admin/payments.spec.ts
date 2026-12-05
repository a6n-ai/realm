import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { customerCreds } from "../helpers/auth";

// The five payment tabs, on both apps. The rows are inserted and removed here, on a cancelled copy of the customer's
// order so labels and dispatch never see them. Nothing is approved, refunded or sent, and nothing calls Stripe: the one
// write reprocesses a made-up event no handler acts on.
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
const order = `ord_e2e${stamp}`;
const transfer = `pay_e2et${stamp}`;
const card = `pay_e2ec${stamp}`;
const event = `evt_e2e${stamp}`;
const memo = `E2E ledger ${stamp}`;
const claim = `E2E claim ${stamp}`;

const state = () =>
  withDb(async (sql) => {
    const [row] = await sql`
      select (select string_agg(p.status::text, ',' order by p.public_id) from payments p join orders o on o.id = p.order_id where o.public_id = ${order}) as payments,
             (select count(*)::int from ledger_entries l join orders o on o.id = l.order_id where o.public_id = ${order}) as ledger`;
    return { payments: row!.payments as string, ledger: row!.ledger as number };
  });

test.beforeAll(async () => {
  await withDb(async (sql) => {
    const now = Date.now();
    const [copy] = await sql`
      insert into orders
      select (jsonb_populate_record(o, jsonb_build_object('id', next_id(), 'public_id', ${order}::text, 'deployment_id', ${`E2E-${stamp}`}::text, 'status', 'cancelled', 'created_at', o.created_at - 1))).*
      from orders o join users u on u.id = o.user_id where u.email = ${customerCreds().email} order by o.created_at desc limit 1
      returning id, user_id`;
    await sql`
      insert into payments (public_id, created_at, order_id, amount, method, status, reference, claimed_at)
      values (${transfer}, ${now}, ${copy!.id}, '12.34', 'etransfer', 'pending_verification', ${`E2E ref ${stamp}`}, ${now})`;
    const [paid] = await sql`
      insert into payments (public_id, created_at, order_id, amount, method, status, captured_at)
      values (${card}, ${now}, ${copy!.id}, '23.45', 'stripe', 'paid', ${now}) returning id`;
    await sql`
      insert into ledger_entries (public_id, created_at, user_id, order_id, direction, type, amount, memo)
      values (${`led_e2e${stamp}`}, ${now}, ${copy!.user_id}, ${copy!.id}, 'credit', 'payment', '23.45', ${memo})`;
    await sql`
      insert into order_activities (public_id, created_at, order_id, type, note)
      values (${`oac_e2e${stamp}`}, ${now}, ${copy!.id}, 'payment_claimed', ${claim})`;
    await sql`
      insert into stripe_events (event_id, type, payment_id, payload, received_at, error)
      values (${event}, 'e2e.noop', ${paid!.id}, ${sql.json({ id: event, type: "e2e.noop", data: { object: {} } })}, ${now}, ${`E2E stuck ${stamp}`})`;
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    await sql`delete from stripe_events where event_id = ${event}`;
    for (const table of ["order_activities", "ledger_entries", "payments"]) {
      await sql`delete from ${sql(table)} where order_id in (select id from orders where public_id = ${order})`;
    }
    await sql`delete from orders where public_id = ${order}`;
  });
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("payments opens on e-transfers; the reject and detail dialogs close without changing anything", async ({ page }) => {
  const before = await state();
  await page.goto("/dashboard/payments");
  await expect(page).toHaveURL(/\/dashboard\/payments\/requests/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Payments" })).toBeVisible({ timeout: 30_000 });
  await page.goto(`/dashboard/payments/requests?q=${stamp}`);
  const row = page.getByRole("row").filter({ hasText: `E2E ref ${stamp}` });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await expect(row.getByRole("button", { name: "Approve" })).toBeEnabled();
  await row.getByRole("button", { name: "Reject" }).click();
  const reject = page.getByRole("dialog", { name: /Reject this e-transfer/ });
  await expect(reject).toBeVisible();
  await reject.getByRole("button", { name: "Cancel" }).click();
  await expect(reject).toBeHidden();
  await row.getByRole("button", { name: "View e-transfer" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await state()).toEqual(before);

  await page.getByRole("tab", { name: "All payments" }).click();
  await expect(page).toHaveURL(/\/dashboard\/payments\/all/, { timeout: 30_000 });
  await page.goto(`/dashboard/payments/all?q=${order}`);
  await expect(page.getByText("$12.34").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("$23.45").filter({ visible: true }).first()).toBeVisible();
});

test("stripe: refund and reconcile open and close without running", async ({ page }) => {
  const before = await state();
  await page.goto(`/dashboard/payments/stripe?q=${order}`);
  await expect(page.getByText("$23.45").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("button", { name: "Refund" }).filter({ visible: true }).first().click();
  const refund = page.getByRole("dialog", { name: /Refund card payment/ });
  await expect(refund).toBeVisible();
  await refund.getByRole("button", { name: "Cancel" }).click();
  await expect(refund).toBeHidden();
  await page.getByRole("button", { name: /Reconcile with Stripe/ }).click();
  await expect(page.getByRole("dialog", { name: /Reconcile with Stripe/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await state()).toEqual(before);
});

test("ledger and provider logs list the rows; reprocessing a stuck event updates without a reload", async ({ page }) => {
  await page.goto(`/dashboard/payments/ledger?q=${stamp}`);
  await expect(page.getByText(memo).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/dashboard/payments/logs?q=${stamp}`);
  await expect(page.getByText(claim).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(`E2E stuck ${stamp}`).filter({ visible: true }).first()).toBeVisible();
  await settle(page);
  const reprocess = page.getByRole("button", { name: "Reprocess" }).filter({ visible: true });
  await reprocess.first().click();
  await expect(reprocess).toHaveCount(0, { timeout: 30_000 });
  await withDb(async (sql) => {
    const [row] = await sql`select processed_at from stripe_events where event_id = ${event}`;
    expect(row!.processed_at).not.toBeNull();
  });
});

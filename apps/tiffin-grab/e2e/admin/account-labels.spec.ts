import { randomBytes } from "node:crypto";
import { inflateSync } from "node:zlib";
import type { Page, Response } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { adminCreds } from "../helpers/auth";
import { PLAN_START, addDays } from "../helpers/plan-dates";

// Account settings and daily labels, on both apps.
test.describe.configure({ mode: "serial" });

async function withDb<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  // Realtime polling never goes idle; a short settle is enough for the forms to hydrate.
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("account profile: /dashboard/account leads there; a new name saves and reaches the shell without a reload", async ({ page }) => {
  await page.goto("/dashboard/account");
  await expect(page).toHaveURL(/\/dashboard\/account\/profile$/, { timeout: 30_000 });
  await open(page, "/dashboard/account/profile", "Account");
  const name = page.getByLabel("Name", { exact: true });
  const original = await name.inputValue();
  const changed = `Parity ${randomBytes(3).toString("hex")}`;
  await name.fill(changed);
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile updated.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(changed).first()).toBeVisible({ timeout: 30_000 });
  await name.fill(original);
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText(changed)).toHaveCount(0, { timeout: 30_000 });
});

test("account contact: a phone saves and is still there after a reload", async ({ page }) => {
  // The form requires a number and the seeded admin has none, so the row is put back directly.
  const [before] = await withDb((sql) => sql`select phone from users where email = ${adminCreds().email}`);
  try {
    await open(page, "/dashboard/account/contact", "Account");
    const phone = page.getByLabel("Phone", { exact: true });
    // Random: the same number as the stored one would leave Save disabled.
    const last = String(1000 + (randomBytes(2).readUInt16BE() % 9000));
    await phone.fill(`+1647555${last}`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Contact details saved.")).toBeVisible({ timeout: 30_000 });
    await open(page, "/dashboard/account/contact", "Account");
    await expect(phone).toHaveValue(new RegExp(`647.?555.?${last}`));
  } finally {
    await withDb(async (sql) => void (await sql`update users set phone = ${before!.phone} where email = ${adminCreds().email}`));
  }
});

// Nothing here is really saved: a set PIN would arm the idle lock for the shared admin, and a new password or email
// would end the other specs' sessions. A refused PIN still runs the action.
test("account security: a wrong current password is refused, and the PIN hash never leaves the server", async ({ page }) => {
  const canary = `canarypin${randomBytes(12).toString("hex")}`;
  const bodies: string[] = [];
  const collect = async (r: Response) => void bodies.push(await r.text().catch(() => ""));
  await withDb(async (sql) => void (await sql`update users set pin_hash = ${canary} where email = ${adminCreds().email}`));
  try {
    page.on("requestfinished", (req) => void req.response().then((r) => (r ? collect(r) : undefined)));
    await open(page, "/dashboard/account/security", "Account");
    await expect(page.getByRole("heading", { name: "Update PIN" })).toBeVisible();
    // A navigation inside the app, so the TanStack build answers through a server function too.
    await page.getByRole("link", { name: "Contact" }).filter({ visible: true }).first().click();
    await expect(page.getByLabel("Phone", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("link", { name: "Security" }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "Update PIN" })).toBeVisible({ timeout: 30_000 });
    // The shared PinForm's password label is not tied to its input.
    await page.locator("#pin input[name=currentPassword]").first().fill("not-the-password");
    for (const label of ["New PIN", "Confirm PIN"]) {
      await page.getByRole("textbox", { name: label }).click();
      await page.keyboard.type("4821");
    }
    await page.getByRole("button", { name: "Update PIN" }).click();
    await expect(page.getByText("Password is incorrect")).toBeVisible({ timeout: 30_000 });
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.some((b) => b.includes(canary))).toBe(false);
  } finally {
    await withDb(async (sql) => void (await sql`update users set pin_hash = null where email = ${adminCreds().email}`));
  }
});

// The first Thursday of the seeded plan: its menu week is released and no other spec moves it. These tests only read it.
const DAY = addDays(PLAN_START, 3);

test("daily labels: the day loads, tabs switch without leaving, Today moves the day", async ({ page }) => {
  await open(page, `/dashboard/labels?date=${DAY}`, "Daily labels");
  await expect(page.getByRole("button", { name: "Print labels" })).toBeVisible();
  await page.getByRole("tab", { name: /Deliveries/ }).click();
  await expect(page).toHaveURL(/tab=deliveries/);
  await expect(page.getByRole("tab", { name: /Deliveries/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("columnheader", { name: /Delivery ID/ })).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(`date=${DAY}`), { timeout: 30_000 });
  await expect(page).toHaveURL(/tab=deliveries/);
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0, { timeout: 30_000 });
});

test("daily labels: print downloads a PDF, export downloads a workbook", async ({ page }) => {
  await open(page, `/dashboard/labels?date=${DAY}`, "Daily labels");
  const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Print labels" }).click()]);
  expect(pdf.suggestedFilename()).toBe(`labels-${DAY}.pdf`);
  const [xlsx] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Export to Excel" }).click()]);
  expect(xlsx.suggestedFilename()).toBe(`kitchen-packing-${DAY}.xlsx`);
});

/** The text of a react-pdf document set in a standard font: its deflated content streams hold hex strings. */
function pdfText(bytes: Buffer): string {
  let text = "";
  for (const [, stream] of bytes.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(stream!, "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const [, run] of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) text += `${[...run!.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1]!, "hex").toString("latin1")).join("")}\n`;
  }
  return text;
}

test("labels PDF: same content, headers and refusals on both apps", async ({ page, browser, baseURL }) => {
  const ok = await page.request.get(`/dashboard/labels/pdf?date=${DAY}`);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("application/pdf");
  expect(ok.headers()["content-disposition"]).toBe(`attachment; filename="labels-${DAY}.pdf"`);
  // Next appends its own directives; what matters is that names and addresses are never cached.
  expect(ok.headers()["cache-control"]).toContain("no-store");
  const bytes = await ok.body();
  expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
  expect(pdfText(bytes)).toContain("QA Customer");
  expect((await page.request.get("/dashboard/labels/pdf")).status()).toBe(400);
  expect((await page.request.get("/dashboard/labels/pdf?date=2039-03-14")).status()).toBe(409);
  const customer = await browser.newContext({ baseURL, storageState: "e2e/.auth/customer.json" });
  const refused = await customer.request.get(`/dashboard/labels/pdf?date=${DAY}`, { maxRedirects: 0 });
  expect(refused.status()).not.toBe(200);
  expect((await refused.body()).subarray(0, 4).toString()).not.toBe("%PDF");
  await customer.close();
});

import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import type { Page } from "@playwright/test";

// Settings pages of plan 3c: each loads and saves one change, on the Next preview and on the TanStack Worker.
test.describe.configure({ mode: "serial" });

async function hydrated(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  // Realtime polling never goes idle; a short settle is enough for the forms to hydrate.
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("lead sources: a new source is listed after it is added", async ({ page }) => {
  const stamp = `${Date.now()}`.slice(-7);
  await hydrated(page, "/dashboard/settings/lead-sources", "Lead sources");
  await page.getByRole("button", { name: "Add source" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Label").fill(`E2E source ${stamp}`);
  await dialog.getByLabel("Key").fill(`e2e_${stamp}`);
  await dialog.getByRole("button", { name: /^(add|save|create)/i }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  // Without a reload: the write refreshes the page's data.
  await expect(page.getByText(`E2E source ${stamp}`).first()).toBeVisible({ timeout: 30_000 });
});

test("public website FAQ: a question can be added and retired", async ({ page }) => {
  const question = `E2E question ${Date.now()}`;
  await hydrated(page, "/dashboard/settings/public-website/faq", "FAQ");
  await page.getByRole("button", { name: "Add FAQ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question").fill(question);
  await dialog.getByLabel("Answer").fill("e2e answer");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const row = page.locator("li, tr, div").filter({ hasText: question }).filter({ has: page.getByRole("button") }).last();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole("button").first().click();
  await page.getByRole("dialog").getByRole("button", { name: /retire/i }).click();
  await expect(page.getByText("FAQ retired").first()).toBeVisible({ timeout: 30_000 });
});

test("owner assignment: the order strategy saves", async ({ page }) => {
  const path = "/dashboard/settings/owner-assignment?entity=order";
  await hydrated(page, path, "Owner assignment");
  const radios = () => page.getByRole("radio");
  const checked = async () => (await radios().evaluateAll((els) => els.findIndex((e) => e.getAttribute("aria-checked") === "true" || (e as HTMLInputElement).checked)));
  const before = await checked();
  expect(before).toBeGreaterThanOrEqual(0);
  for (const want of [before === 0 ? 1 : 0, before]) {
    await radios().nth(want).click({ force: true });
    const [answer] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && !r.url().includes("/api/"), { timeout: 30_000 }), page.getByRole("button", { name: /^save/i }).first().click()]);
    expect(answer.ok()).toBe(true);
    await hydrated(page, path, "Owner assignment");
    expect(await checked()).toBe(want);
  }
});

test("scheduled jobs: the list opens a job, and a manual run is recorded", async ({ page }) => {
  await hydrated(page, "/dashboard/settings/scheduled-jobs", "Scheduled jobs");
  await page.locator('a[href="/dashboard/settings/scheduled-jobs/complete-plans"]').click();
  await expect(page).toHaveURL(/scheduled-jobs\/complete-plans/, { timeout: 30_000 });
  await expect(page.getByText("Run history").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByRole("button", { name: /run now/i }).click();
  await expect(page.getByText("Never recorded")).toHaveCount(0, { timeout: 60_000 });
});

test("activity logs: both tabs render their tables", async ({ page }) => {
  await hydrated(page, "/dashboard/settings/logs", "Logs");
  await expect(page.getByText("Activity", { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Customer logs" }).click();
  await expect(page).toHaveURL(/logs\/customers/, { timeout: 30_000 });
  await expect(page.getByText("Customer activity").first()).toBeVisible({ timeout: 30_000 });
});

test("settings index and public website: their cards lead on", async ({ page }) => {
  await hydrated(page, "/dashboard/settings", "Settings");
  await expect(page.locator('a[href="/dashboard/settings/general"]').first()).toContainText("General");
  await hydrated(page, "/dashboard/settings/public-website", "Public Website");
  await page.getByRole("link", { name: /FAQ Questions/i }).click();
  await expect(page.getByRole("heading", { level: 1, name: "FAQ" })).toBeVisible({ timeout: 30_000 });
});

test("holidays: the list and the declare dialog", async ({ page }) => {
  await hydrated(page, "/dashboard/settings/holidays", "Holidays");
  await page.getByRole("button", { name: "Declare holiday" }).first().click();
  await expect(page.getByRole("dialog").getByLabel("Name")).toBeVisible();
});

test("promotions: a new promotion is saved and listed", async ({ page }) => {
  const title = `E2E promo ${Date.now()}`;
  await hydrated(page, "/dashboard/settings/promotions", "Promotions");
  await page.getByRole("link", { name: /new promotion/i }).or(page.getByRole("button", { name: /new promotion/i })).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "New promotion" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
  await page.getByLabel("Title", { exact: true }).fill(title);
  const [answer] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && !r.url().includes("/api/"), { timeout: 30_000 }), page.getByRole("button", { name: /^(save|create)/i }).first().click()]);
  expect(answer.ok()).toBe(true);
  await hydrated(page, "/dashboard/settings/promotions", "Promotions");
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
});

test("google analytics: the measurement id saves; reviews page loads", async ({ page }) => {
  const path = "/dashboard/settings/google-analytics";
  await hydrated(page, path, "Google Analytics");
  const id = `G-E2E${`${Date.now()}`.slice(-7)}`;
  await page.getByLabel("Measurement ID").fill(id);
  await page.getByRole("button", { name: /^save/i }).first().click();
  await expect(page.getByText("Google Analytics saved").first()).toBeVisible({ timeout: 30_000 });
  await hydrated(page, path, "Google Analytics");
  await expect(page.getByLabel("Measurement ID")).toHaveValue(id);
  await hydrated(page, "/dashboard/settings/google-reviews", "Google Reviews");
  await expect(page.getByText("Business listing").first()).toBeVisible();
});

test("holiday detail: a declared day opens; an unknown one is not found", async ({ page }) => {
  // Inserted directly, years ahead: declaring through the dialog would move seeded deliveries.
  const name = `E2E closed day ${Date.now()}`;
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`
    insert into holidays (public_id, created_at, updated_at, organization_id, date, name)
    select ${`hol_e2e${Date.now()}`}, ${Date.now()}, ${Date.now()}, id, '2039-03-17', ${name} from organization limit 1
    on conflict (organization_id, date) do update set name = excluded.name
    returning public_id`.finally(() => sql.end());
  await page.goto(`/dashboard/settings/holidays/${row!.public_id}`);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("All placed. Nothing left to do for this holiday.").first()).toBeVisible();
  await page.goto("/dashboard/settings/holidays/hol_nope");
  await expect(page.getByText(/page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

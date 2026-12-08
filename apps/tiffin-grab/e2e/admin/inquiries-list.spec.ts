import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// The Inquiries list, its two views, the import page and one inquiry, on both apps. Read only: forms are opened and closed.
const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("inquiries: bare landing is mine, a search and the view switch under slow data keep the page", async ({ page }) => {
  await page.goto("/dashboard/inquiries");
  await expect(page).toHaveURL(/\/dashboard\/inquiries\?owner=me$/, { timeout: 30_000 });
  const title = page.getByRole("heading", { level: 1, name: "Inquiries", exact: true }).filter({ visible: true });
  await expect(title).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Took plan/trial", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  const search = page.getByPlaceholder(/search/i).filter({ visible: true }).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await settle(page);

  await slowPageData(page);
  await search.click();
  await search.pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search)).toBe(true);
  await expect(search).toHaveValue("a");
  await expect(page).toHaveURL(/[?&]q=a/, { timeout: 30_000 });
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);
  await settle(page);

  const renewals = page.getByRole("tab", { name: "Renewals", exact: true });
  await renewals.click();
  await expect(page).toHaveURL(/view=renewals/, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /^To renew/ }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Next renewals", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(title).toBeVisible();
});

test("inquiries: the Renewals crumb lands on the view, and the import page opens", async ({ page }) => {
  await page.goto("/dashboard/inquiries/renewals");
  await expect(page).toHaveURL(/\/dashboard\/inquiries\?view=renewals$/, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /^To renew/ }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });

  await page.goto("/dashboard/inquiries/import");
  await expect(page.getByRole("heading", { level: 1, name: "Import inquiries", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
});

test("inquiry detail: the contact editor opens and closes, an unknown id is not found", async ({ page }) => {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  // The seed has no open inquiry, so this adds one of its own; the database is disposable.
  const row = { id: "inq_e2e_detail", name: "E2E Detail Lead" };
  await sql`
    insert into inquiries (public_id, created_at, updated_at, full_name, source_id, organization_id)
    select ${row.id}, ${Date.now()}, ${Date.now()}, ${row.name}, s.id, o.id
    from lead_sources s, organization o where o.is_default_location order by s.id limit 1
    on conflict (public_id) do update set organization_id = excluded.organization_id`.finally(() => sql.end());

  await page.goto(`/dashboard/inquiries/${row.id}`);
  const edit = page.getByRole("button", { name: "Edit contact" }).filter({ visible: true }).first();
  await expect(edit).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(row.name).filter({ visible: true }).first()).toBeVisible();
  await settle(page);
  await edit.click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.goto("/dashboard/inquiries/inq_nope");
  await expect(page.getByText(/tiffin went to the wrong|page you asked for is not here|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

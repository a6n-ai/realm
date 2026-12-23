import { test, expect } from "../fixtures";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

// Organization overview, the clients list, one client and the old links, on both apps. Read only.
test("organization: overview figures, the clients list and one client", async ({ page }) => {
  await page.goto("/dashboard/organization");
  await expect(page).toHaveURL(/\/dashboard\/organization\/overview/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Organization" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Pending invites", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Needs attention", { exact: true })).toBeVisible();

  await page.goto("/dashboard/organization/settings");
  await expect(page.getByText("Staff seats", { exact: true })).toBeVisible({ timeout: 30_000 });
  const client = page.locator('a[href^="/dashboard/organization/settings/"]').filter({ visible: true }).first();
  const href = await client.getAttribute("href");
  await page.goto(href!);
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Client code")).toHaveValue(/\S/, { timeout: 30_000 });
  await expect(page.getByText("Staff who belong to this client")).toBeVisible();
});

test("the old invites link lands on People with its filter", async ({ page }) => {
  await page.goto("/dashboard/organization/invites?status=expired");
  await expect(page).toHaveURL(/\/dashboard\/organization\/people\?invite=expired/, { timeout: 30_000 });
});

test("a client who does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/organization/settings/org_nosuchclient");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

const settle = (page: import("@playwright/test").Page) => page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

test("people: a search under slow data keeps the box, and a person opens", async ({ page }) => {
  await page.goto("/dashboard/organization/people");
  const search = page.getByPlaceholder(/^Search( users)?…$/).filter({ visible: true }).first();
  await expect(search).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No password yet", { exact: true }).first()).toBeVisible();
  const person = page.locator('a[href^="/dashboard/organization/people/"]').filter({ visible: true }).first();
  const href = (await person.getAttribute("href"))!;
  await settle(page);

  await slowPageData(page);
  await search.click();
  await search.pressSequentially("a", { delay: 50 });
  expect(await stayedVisible(page, search)).toBe(true);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("a");
  await page.unroute(/\/_serverFn\/|[?&]_rsc=/);

  // The old ?member= link and the person's own URL land on the same page.
  await page.goto(`/dashboard/organization/people?member=${href.split("/").pop()}`);
  await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 30_000 });
  // Next keeps the page it left in the DOM, hidden.
  await expect(page.getByRole("heading", { name: "Access by area" }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Contact and actions" }).filter({ visible: true })).toBeVisible();
});

test("roles: the table, a role's editor, and the new-role dialog cancelled", async ({ page }) => {
  await page.goto("/dashboard/organization/roles");
  const role = page.getByRole("cell", { name: /^owner/i }).filter({ visible: true }).first();
  await expect(role).toBeVisible({ timeout: 30_000 });
  await settle(page);
  await page.getByRole("button", { name: "New role" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Create role" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await role.click();
  await expect(page).toHaveURL(/roles\?role=owner/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Members with this role" }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
});

test("a person who does not exist is not found", async ({ page }) => {
  await page.goto("/dashboard/organization/people/mem_nosuchperson");
  await expect(page.getByText(/tiffin went to the wrong|^not found$/i).first()).toBeVisible({ timeout: 30_000 });
});

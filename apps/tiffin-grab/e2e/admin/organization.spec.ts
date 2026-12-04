import { test, expect } from "../fixtures";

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
